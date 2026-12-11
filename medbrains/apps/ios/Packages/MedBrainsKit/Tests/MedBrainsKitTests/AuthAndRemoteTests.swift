import Foundation
import Security
import XCTest

@testable import MedBrainsKit

/// Covers TenantIdentity, AuthStore, HospitalSignIn, ApiClient, SPKIPinning,
/// HospitalBinder, Remote offline retention, ServerTime, and JSONValue.
final class AuthAndRemoteTests: XCTestCase {
    override func tearDown() {
        MockHTTP.stub(500, "{}")
        UserDefaults.standard.removeObject(forKey: "medbrains.hospital_code")
        super.tearDown()
    }

    /// Creates an AuthStore backed by MockHTTP and an isolated Keychain service.
    @MainActor
    private func makeStore() -> AuthStore {
        AuthStore(client: MockHTTP.client(), secrets: .init(service: "mb.\(UUID().uuidString)"))
    }

    /// Builds a synthetic TenantIdentity fixture.
    private func staff(_ r: String?, _ p: [String] = []) -> TenantIdentity {
        .init(
            tenantId: "t", userId: "u", username: "u", fullName: "S", role: r,
            permissions: p, departmentIds: [])
    }

    func testPortalAndStaffPermissionsEnforceFailClosedAndBypassRoles() {
        let p = staff(nil)
        let n = staff("admin", ["wards.view"])
        XCTAssertFalse(p.isBypassRole || p.can("patients.view") || p.canAny(["opd.view"]))
        XCTAssertTrue(!n.isBypassRole && n.can("wards.view") && !n.can("wards.edit"))
        XCTAssertTrue(n.canAny(["x", "wards.view"]) && !n.canAny(["billing.view"]))
        XCTAssertTrue(staff("super_admin").can("any") && staff("hospital_admin").canAny(["any"]))
    }

    func testTenantIdentityDecodesWithMissingRoleAndExtraKeys() throws {
        let j =
            #"{"tenantId":"t","userId":"u","username":"n","fullName":"N","permissions":["p"],"departmentIds":[],"v2":1}"#
        let d = try JSONDecoder().decode(TenantIdentity.self, from: Data(j.utf8))
        let rt = try JSONDecoder().decode(TenantIdentity.self, from: JSONEncoder().encode(d))
        XCTAssertTrue(d.role == nil && rt == d)
    }

    @MainActor
    func testHospitalLookupShortCircuitsBlankAndSeparates404FromOutages() async {
        let s = makeStore()
        let b = await s.lookUpHospital("  ")
        MockHTTP.stub(404, #"{"error":"nf"}"#)
        let nf = await s.lookUpHospital("NOPE")
        MockHTTP.stub(503, #"{"error":"d","detail":"Maint"}"#)
        let down = await s.lookUpHospital("H")
        MockHTTP.reply(.failure(URLError(.notConnectedToInternet)))
        let off = await s.lookUpHospital("H")
        XCTAssertTrue(b == .unknown && nf == .unknown && down == .failed("Maint"))
        XCTAssertEqual(off, .failed("Could not reach the hospital server."))
    }

    @MainActor
    func testHospitalLookupDecodesSignInOptionsAndEncodesQuery() async {
        let j =
            #"{"code":"H A","name":"C","password":true,"providers":[{"id":"p1","name":"SSO","protocol":"oidc","v2":1}]}"#
        MockHTTP.stub(200, j)
        let res = await makeStore().lookUpHospital(" H A ")
        XCTAssertEqual(MockHTTP.last?.query, "code=H%20A")
        guard case .found(let o) = res else { return XCTFail("found") }
        XCTAssertEqual(o.providers, [.init(id: "p1", name: "SSO", protocol: "oidc")])
    }

    @MainActor
    func testSignInHandlesHospitalRequiredAndAllErrorMappings() async {
        let s = makeStore()
        MockHTTP.stub(200, #"{"hospital_required":true}"#)
        let ok = await s.signIn(username: "u", password: "p")
        XCTAssertTrue(!ok && s.needsHospital && s.identity == nil)
        let checks = [
            (401, #"{"error":"u"}"#, "Wrong"), (500, #"{"error":"e","detail":"DB"}"#, "DB"),
            (200, #"{"bad":1}"#, "understand"),
        ]
        for (c, b, sub) in checks {
            MockHTTP.stub(c, b)
            _ = await s.signIn(username: "u", password: "p")
            XCTAssertTrue(s.lastError?.contains(sub) == true)
        }
        MockHTTP.reply(.failure(URLError(.timedOut)))
        _ = await s.signIn(username: "u", password: "p")
        XCTAssertTrue(s.lastError?.contains("reach") == true)
    }

    @MainActor
    func testHydrateFailsClosedAndRememberForgetClearsHospital() async {
        let s = makeStore()
        await s.hydrate()
        s.rememberHospital("HB")
        let kept = s.rememberedHospitalCode
        s.forgetHospital()
        XCTAssertTrue(!s.isHydrating && s.identity == nil && kept == "HB")
    }

    func testApiClientDownloadEmptyAnd401Handler() async throws {
        let api = MockHTTP.client(variant: "patient")
        let box = MockHTTP.Box()
        await api.setUnauthorizedHandler { box.lock.withLock { box.flag = true } }
        MockHTTP.stub(200, "AB")
        let raw = try await api.download("/api/f")
        let hdr = MockHTTP.last?.client
        MockHTTP.stub(204, "")
        let _: Empty = try await api.request(.delete, "/api/x")
        MockHTTP.stub(401, "nope")
        let got401 = (try? await api.request(.get, "/api/me") as Empty) == nil
        XCTAssertTrue(got401 && raw == Data("AB".utf8) && hdr == "mobile-patient")
        XCTAssertTrue(box.lock.withLock { box.flag })
    }

    func testSpkiPinningAndHospitalBinderFailClosed() async {
        let p = SPKIPinningDelegate.session(pin: "pin=")
        XCTAssertTrue(SPKIPinningDelegate.session(pin: nil) === URLSession.shared)
        XCTAssertTrue(p.delegate is SPKIPinningDelegate)
        p.invalidateAndCancel()
        let rsa = kSecAttrKeyTypeRSA as String
        XCTAssertNotNil(SPKIHeader.for(type: rsa, bits: 2048))
        XCTAssertNil(SPKIHeader.for(type: rsa, bits: 1024))
        let v = BindingVerifier(trustedIssuerKeys: [], allowsPlainHTTP: false)
        let b = HospitalBinder(secrets: .init(service: "mb.\(UUID().uuidString)"), verifier: v)
        let r = try? await b.bind("x", deviceLabel: "i", appVariant: "M", clientVariant: "s")
        XCTAssertNil(r)
    }

    @MainActor
    func testRemoteSeparates403FromOutagesAndRetainsLastGoodValue() async {
        let d = Remote<String>()
        await d.load { throw ApiError(status: 403, message: "No") }
        let o = Remote<String>()
        await o.load { throw URLError(.notConnectedToInternet) }
        let w = Remote<[String]>()
        await w.load { ["Alarm"] }
        await w.load { throw URLError(.timedOut) }
        let stale = w.staleSince
        XCTAssertTrue(d.isNotAvailable && !o.isNotAvailable && w.value == ["Alarm"])
        await w.load { ["Clear"] }
        XCTAssertTrue(stale != nil && w.value == ["Clear"] && w.staleSince == nil)
    }

    @MainActor
    func testRemotePollCancelsAndServerTimeParsesFormats() async throws {
        let r = Remote<Int>()
        let t = Task { await r.poll(every: 60) { 7 } }
        while r.value == nil { await Task.yield() }
        t.cancel()
        await t.value
        let p = try XCTUnwrap(ServerTime.parse("2026-11-09T14:05:30Z"))
        let f = try XCTUnwrap(ServerTime.parse("2026-11-09T14:05:30.123Z"))
        XCTAssertTrue(f > p && r.value == 7 && ServerTime.parse(ServerTime.format(p)) == p)
        XCTAssertTrue(ServerTime.day(nil) == "—" && ServerTime.day("2026-11-09").contains("2026"))
    }

    func testJsonValueRoundTripsPreservesKeysAndScalarIsNoOp() throws {
        let p = try XCTUnwrap(JSONValue(parsing: #"{"s":"ok","n":4.5,"b":true,"z":null,"a":[1]}"#))
        let rt = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(p))
        let obj = JSONValue.object(["camelKey": .string("v"), "snake_key": .bool(false)])
        let d = try JSONEncoder.medbrains.encode(obj)
        let dict = try XCTUnwrap(JSONSerialization.jsonObject(with: d) as? [String: Any])
        XCTAssertTrue(JSONValue(parsing: "{") == nil && rt == p)
        XCTAssertEqual(Set(dict.keys), ["camelKey", "snake_key"])
        XCTAssertEqual(obj.setting("x", to: .number(2))["x"], .number(2))
    }
}

/// Lock-guarded URLProtocol mock for deterministic API tests under Swift 6 concurrency.
final class MockHTTP: URLProtocol, @unchecked Sendable {
    typealias Snap = (path: String, query: String?, client: String?, body: String)
    final class Box: @unchecked Sendable {
        let lock = NSLock()
        var reply: Result<(Int, Data), Error> = .success((500, Data("{}".utf8)))
        var last: Snap?
        var flag = false
    }
    private static let box = Box()
    /// Sets the next reply result and clears the last captured request.
    static func reply(_ r: Result<(Int, Data), Error>) {
        box.lock.withLock {
            box.reply = r
            box.last = nil
        }
    }
    /// Sets the next UTF-8 response body.
    static func stub(_ s: Int, _ b: String) { reply(.success((s, Data(b.utf8)))) }
    /// Returns the last captured request.
    static var last: Snap? { box.lock.withLock { box.last } }
    /// Builds an ApiClient routed exclusively through MockHTTP.
    static func client(variant: String = "staff") -> ApiClient {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.protocolClasses = [MockHTTP.self]
        let s = SecretStore(service: "mb.\(UUID().uuidString)")
        return .init(
            baseURL: URL(string: "https://h.test")!, variant: variant, secrets: s,
            session: .init(configuration: cfg))
    }
    /// Reads request body text from httpBody or httpBodyStream (up to 4 KB).
    private static func readBody(_ req: URLRequest) -> String {
        guard let s = req.httpBodyStream else {
            return String(decoding: req.httpBody ?? Data(), as: UTF8.self)
        }
        s.open()
        var buf = [UInt8](repeating: 0, count: 4096)
        let n = s.read(&buf, maxLength: 4096)
        s.close()
        return n > 0 ? String(decoding: buf.prefix(n), as: UTF8.self) : ""
    }
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let u = request.url!
        let h = request.value(forHTTPHeaderField: "X-MedBrains-Client")
        let snap: Snap = (u.path, u.query, h, Self.readBody(request))
        switch Self.box.lock.withLock({ () -> Result<(Int, Data), Error> in
            Self.box.last = snap
            return Self.box.reply
        }) {
        case .success(let (s, d)):
            let r = HTTPURLResponse(url: u, statusCode: s, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: r, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: d)
            client?.urlProtocolDidFinishLoading(self)
        case .failure(let e): client?.urlProtocol(self, didFailWithError: e)
        }
    }
    override func stopLoading() {}
}
