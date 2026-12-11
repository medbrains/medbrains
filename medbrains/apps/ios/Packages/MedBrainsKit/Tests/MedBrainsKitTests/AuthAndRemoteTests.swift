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
        XCTAssertFalse(p.isBypassRole)
        XCTAssertFalse(p.can("patients.view"))
        XCTAssertFalse(p.canAny(["opd.view"]))
        XCTAssertFalse(n.isBypassRole)
        XCTAssertTrue(n.can("wards.view"))
        XCTAssertFalse(n.can("wards.edit"))
        XCTAssertTrue(n.canAny(["x", "wards.view"]))
        XCTAssertFalse(n.canAny(["billing.view"]))
        XCTAssertTrue(staff("super_admin").can("any"))
        XCTAssertTrue(staff("hospital_admin").canAny(["any"]))
    }

    func testTenantIdentityDecodesWithMissingRoleAndExtraKeys() throws {
        let j =
            #"{"tenantId":"t","userId":"u","username":"n","fullName":"N","permissions":["p"],"departmentIds":[],"v2":1}"#
        let d = try JSONDecoder().decode(TenantIdentity.self, from: Data(j.utf8))
        let rt = try JSONDecoder().decode(TenantIdentity.self, from: JSONEncoder().encode(d))
        XCTAssertNil(d.role)
        XCTAssertEqual(rt, d)
    }

    @MainActor
    func testHospitalLookupShortCircuitsBlankAndSeparates404FromOutages() async {
        let s = makeStore()
        let b = await s.lookUpHospital("  ")
        XCTAssertEqual(b, .unknown)
        XCTAssertNil(MockHTTP.last)
        MockHTTP.stub(404, #"{"error":"nf"}"#)
        let nf = await s.lookUpHospital("NOPE")
        XCTAssertEqual(nf, .unknown)
        MockHTTP.stub(503, #"{"error":"d","detail":"Maint"}"#)
        let down = await s.lookUpHospital("H")
        XCTAssertEqual(down, .failed("Maint"))
        MockHTTP.reply(.failure(URLError(.notConnectedToInternet)))
        let off = await s.lookUpHospital("H")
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
        XCTAssertFalse(ok)
        XCTAssertTrue(s.needsHospital)
        XCTAssertNil(s.identity)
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
        XCTAssertFalse(s.isHydrating)
        XCTAssertNil(s.identity)
        s.rememberHospital("HB")
        XCTAssertEqual(s.rememberedHospitalCode, "HB")
        s.forgetHospital()
        XCTAssertEqual(s.rememberedHospitalCode, "")
    }

    func testApiClientDownloadEmptyAnd401Handler() async throws {
        let api = MockHTTP.client(variant: "patient")
        let box = MockHTTP.Box()
        await api.setUnauthorizedHandler { box.lock.withLock { box.flag = true } }
        MockHTTP.stub(200, "AB")
        let raw = try await api.download("/api/f")
        XCTAssertEqual(raw, Data("AB".utf8))
        XCTAssertEqual(MockHTTP.last?.client, "mobile-patient")
        MockHTTP.stub(204, "")
        let _: Empty = try await api.request(.delete, "/api/x")
        MockHTTP.stub(401, "nope")
        let failed = try? await api.request(.get, "/api/me") as Empty
        XCTAssertNil(failed)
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
        XCTAssertTrue(d.isNotAvailable)
        let o = Remote<String>()
        await o.load { throw URLError(.notConnectedToInternet) }
        XCTAssertFalse(o.isNotAvailable)
        let w = Remote<[String]>()
        await w.load { ["Alarm"] }
        await w.load { throw URLError(.timedOut) }
        XCTAssertEqual(w.value, ["Alarm"])
        XCTAssertNotNil(w.staleSince)
        await w.load { ["Clear"] }
        XCTAssertEqual(w.value, ["Clear"])
        XCTAssertNil(w.staleSince)
    }

    @MainActor
    func testRemotePollCancelsAndServerTimeParsesFormats() async throws {
        let r = Remote<Int>()
        let t = Task { await r.poll(every: 60) { 7 } }
        var spins = 0
        while r.value == nil && spins < 1_000 {
            await Task.yield()
            spins += 1
        }
        t.cancel()
        await t.value
        XCTAssertEqual(r.value, 7, "poll did not publish its first value")
        let p = try XCTUnwrap(ServerTime.parse("2026-11-09T14:05:30Z"))
        let f = try XCTUnwrap(ServerTime.parse("2026-11-09T14:05:30.123Z"))
        XCTAssertGreaterThan(f, p)
        XCTAssertEqual(ServerTime.parse(ServerTime.format(p)), p)
        XCTAssertEqual(ServerTime.day(nil), "—")
        XCTAssertTrue(ServerTime.day("2026-11-09").contains("2026"))
    }

    func testJsonValueRoundTripsPreservesKeysAndScalarIsNoOp() throws {
        let p = try XCTUnwrap(JSONValue(parsing: #"{"s":"ok","n":4.5,"b":true,"z":null,"a":[1]}"#))
        let rt = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(p))
        let obj = JSONValue.object(["camelKey": .string("v"), "snake_key": .bool(false)])
        let d = try JSONEncoder.medbrains.encode(obj)
        let dict = try XCTUnwrap(JSONSerialization.jsonObject(with: d) as? [String: Any])
        XCTAssertNil(JSONValue(parsing: "{"))
        XCTAssertEqual(rt, p)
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
        let u = URL(string: "https://h.test")!
        return .init(baseURL: u, variant: variant, secrets: s, session: .init(configuration: cfg))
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
