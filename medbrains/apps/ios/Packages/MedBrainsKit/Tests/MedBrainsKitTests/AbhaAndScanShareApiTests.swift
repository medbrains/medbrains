import Foundation
import XCTest

@testable import MedBrainsKit

/// Covers AbhaApi and ScanShareApi routing, payload shaping, binary downloads,
/// fail-closed errors, and backward-compatible Codable decoding.
final class AbhaAndScanShareApiTests: XCTestCase {
    private let step = #"{"id":"v1","stage":"otp_sent","accounts":[],"suggestions":[],"v2":1}"#
    private let share =
        #"{"id":"s1","status":"waiting","abha_address":"a@abdm","profile":{"abha_address":"a@abdm","first_name":"Asha","x":1},"expires_at":"2026-11-09T10:00:00Z","created_at":"2026-11-09T09:00:00Z","v2":1}"#
    private var abha: AbhaApi { .init(client: MockHTTP.client()) }
    private var scan: ScanShareApi { .init(client: MockHTTP.client()) }

    func testAbhaStartTrimsValueAndSendsOtpViaOnlyWhenAllowed() async throws {
        MockHTTP.stub(200, step)
        let s = try await abha.start(.abhaNumber, value: " 91-1111-2222-3333 ", via: .aadhaar)
        let firstBody = MockHTTP.last?.body ?? ""
        XCTAssertEqual(s.stageKind, .otpSent)
        XCTAssertTrue(firstBody.contains(#""value":"91-1111-2222-3333""#))
        XCTAssertTrue(firstBody.contains(#""otp_via":"aadhaar""#))
        _ = try await abha.start(.aadhaar, value: "123456789012", via: .abdm)
        XCTAssertFalse(MockHTTP.last?.body.contains("otp_via") == true)
    }

    func testAbhaSubmitOtpAndResendHitVerificationPaths() async throws {
        MockHTTP.stub(200, step)
        _ = try await abha.submitOtp("v1", otp: "123456")
        XCTAssertEqual(MockHTTP.last?.path, "/api/abdm/abha/verifications/v1/otp")
        _ = try await abha.resend("v1", value: "999988887777")
        XCTAssertEqual(MockHTTP.last?.path, "/api/abdm/abha/verifications/v1/resend")
    }

    func testAbhaChooseAccountAndReadQrDecodeBackwardCompat() async throws {
        MockHTTP.stub(200, step)
        _ = try await abha.chooseAccount("v1", abhaNumber: "91111122223333")
        XCTAssertEqual(MockHTTP.last?.path, "/api/abdm/abha/verifications/v1/account")
        MockHTTP.stub(200, #"{"abha_number":"91-1111-2222-3333","name":"Asha","v2":1}"#)
        let card = try await abha.readQr("qr")
        XCTAssertEqual(card.abhaNumber, "91-1111-2222-3333")
        XCTAssertNil(card.abhaAddress)
    }

    func testAbhaEnrolmentStartOtpResendAndMobileOtpRoutes() async throws {
        MockHTTP.stub(200, step)
        _ = try await abha.startEnrolment(aadhaar: "123456789012", consent: true)
        _ = try await abha.enrolmentOtp("e1", otp: "111222", mobile: "9876543210")
        _ = try await abha.resendEnrolment("e1", aadhaar: nil)
        _ = try await abha.enrolmentMobileOtp("e1", otp: "654321")
        XCTAssertEqual(MockHTTP.last?.path, "/api/abdm/abha/enrolments/e1/mobile-otp")
    }

    func testAbhaEnrolmentChooseAndKeepExistingAddressFlags() async throws {
        MockHTTP.stub(200, step)
        _ = try await abha.chooseAddress("e1", address: "a@abdm")
        XCTAssertTrue(MockHTTP.last?.body.contains(#""keep_existing":false"#) == true)
        _ = try await abha.keepExistingAddress("e1")
        XCTAssertTrue(MockHTTP.last?.body.contains(#""keep_existing":true"#) == true)
    }

    func testAbhaCardQrDownloadsAndSortedLinkFields() async throws {
        MockHTTP.stub(200, "OK")
        let bytes = [try await abha.card("v1"), try await abha.qr("v1")]
        XCTAssertEqual(bytes, [Data("OK".utf8), Data("OK".utf8)])
        MockHTTP.stub(200, #"{"linked":true}"#)
        try await abha.link("v1", patientId: "p1", apply: [.name, .dateOfBirth, .gender])
        XCTAssertTrue(MockHTTP.last?.body.contains(#"["date_of_birth","gender","name"]"#) == true)
    }

    func testScanShareQueueAndVerificationRoutes() async throws {
        MockHTTP.stub(200, "[\(share)]")
        let q = try await scan.queue()
        XCTAssertEqual(q.first?.profile.firstName, "Asha")
        MockHTTP.stub(200, step)
        let v = try await scan.verification("s1")
        XCTAssertEqual(v.id, "v1")
        XCTAssertEqual(MockHTTP.last?.path, "/api/abdm/scan-share/s1/verification")
    }

    func testScanShareCompleteAndDismissRoutes() async throws {
        MockHTTP.stub(200, share)
        let ids = [
            try await scan.complete("s1", patientId: "p1").id, try await scan.dismiss("s1").id,
        ]
        XCTAssertEqual(ids, ["s1", "s1"])
        XCTAssertEqual(MockHTTP.last?.path, "/api/abdm/scan-share/s1/dismiss")
    }

    func testAbhaApiPropagatesAuthzErrorFailClosed() async {
        MockHTTP.stub(403, #"{"error":"forbidden","detail":"Denied"}"#)
        do {
            _ = try await abha.submitOtp("v1", otp: "000000")
            XCTFail("ApiError")
        } catch let e as ApiError {
            XCTAssertEqual(e.status, 403)
            XCTAssertEqual(e.message, "Denied")
        } catch { XCTFail() }
    }

    func testAbhaStepBackwardCompatDecodesUnknownStage() throws {
        let raw = #"{"id":"v2","stage":"future_stage","accounts":[],"suggestions":[],"v3":1}"#
        let d = try JSONDecoder.medbrains.decode(AbhaVerificationStep.self, from: Data(raw.utf8))
        XCTAssertNil(d.stageKind)
        XCTAssertNil(d.profile)
    }
}
