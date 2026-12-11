import Foundation
import XCTest

@testable import MedBrainsKit

/// Covers StickyNotes, UhiRequests, and AbdmRecords labels, tones, API clients,
/// query escaping, and backward-compatible Codable decoding.
final class ClinicalModulesCoverageTests: XCTestCase {
    private var notes: StickyNotesApi { .init(client: MockHTTP.client()) }
    private var uhi: UhiRequestsApi { .init(client: MockHTTP.client()) }
    private var records: AbdmRecordsApi { .init(client: MockHTTP.client()) }
    private let uhiAmb =
        #"{"id":"r1","service":"ambulance","state":"pending","summary":"P","appointment_id":"a1","updated_at":"","lab_order_ids":[],"home_collection":false,"v2":1}"#
    private let crJson =
        #"{"id":"cr1","purpose_code":"CAREMGT","hi_types":[],"date_from":"","date_to":"","data_erase_at":"","status":"awaiting_patient","requester_name":"Dr","requested_at":"","status_at":"","records_received":1,"records_held":3,"v2":1}"#

    /// Decodes a JSON fixture using MedBrains snake_case decoder.
    private func dec<T: Decodable>(_ t: T.Type, _ j: String) throws -> T {
        try JSONDecoder.medbrains.decode(t, from: Data(j.utf8))
    }

    func testStickyNotesLabelsExpiresAtAndTones() throws {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(StickyNotes.Filter.allCases.map(\.label), ["Active", "Resolved"])
        let exp = StickyNotes.expiresAt(.endOfToday, at: nil, now: now, calendar: utc)
        XCTAssertEqual(utc.component(.hour, from: try XCTUnwrap(ServerTime.parse(exp))), 23)
        let tones = ["blue", "green", "pink", "yellow", "x"].map(StickyNotes.tone)
        XCTAssertEqual(tones, [.info, .success, .danger, .warning, .neutral])
    }

    func testStickyNotesShareIdsBoardAndRecipient() throws {
        let j =
            #"{"id":"n1","body":"x","colour":"blue","pinned":false,"author_id":"u1","author_name":"Dr","created_at":"","updated_at":"","shares":[{"id":"s1","department_id":"d1","label":"ICU"},{"id":"s2","user_id":"u2","label":"Dr"}],"is_system":false,"auto_resolve":false,"can_auto_resolve":false,"v2":1}"#
        let note = try dec(StickyNotes.Note.self, j)
        let ids = StickyNotes.shareIds(note)
        let b = StickyNotes.Board(departmentId: "d1", departmentName: "ICU", notes: [note])
        XCTAssertEqual(ids.departments, ["d1"])
        XCTAssertEqual(ids.users, ["u2"])
        XCTAssertEqual(b.id, "d1")
    }

    func testStickyNotesApiCrudAndQueryEscaping() async throws {
        let d = StickyNotes.Draft(body: "x", colour: "yellow", pinned: false, expiresAt: nil)
        MockHTTP.stub(200, #"{"mine":[],"shared_with_me":[],"boards":[],"can_moderate":true}"#)
        let list = try await notes.list()
        XCTAssertTrue(list.canModerate)
        MockHTTP.stub(200, #"{"id":"n9"}"#)
        let ids = [try await notes.create(d), try await notes.update("n9", d)]
        XCTAssertEqual(ids, ["n9", "n9"])
        MockHTTP.stub(204, "")
        try await notes.remove("n9")
        MockHTTP.stub(200, #"{"departments":[{"id":"d1","name":"A&B+C"}],"users":[]}"#)
        let found = try await notes.recipients("A&B+C")
        XCTAssertEqual(found.departments.count, 1)
        XCTAssertEqual(MockHTTP.last?.query, "q=A%26B%2BC")
    }

    func testStickyNotesApiSharesAndAutoResolve() async throws {
        MockHTTP.stub(204, "")
        try await notes.setShares("n9", departments: ["d2", "d1"], users: ["u1"])
        XCTAssertTrue(MockHTTP.last?.body.contains(#"["d1","d2"]"#) == true)
        try await notes.removeShare("s1")
        try await notes.setAutoResolve("n9", true)
        XCTAssertTrue(MockHTTP.last?.body.contains(#""auto_resolve":true"#) == true)
    }

    func testUhiRequestsLabelsAndAppointmentPaymentRules() throws {
        XCTAssertEqual(UhiRequests.Filter.allCases.map(\.label), ["Waiting for us", "All"])
        XCTAssertEqual(UhiRequests.serviceLabel("blood_bank"), "Blood")
        let j =
            #"{"id":"1","service":"physical_consultation","state":"confirmed","summary":"","appointment_id":"a1","updated_at":"","payment_type":"ON-ORDER","payment_status":"PAID","amount":"500","lab_order_ids":[],"home_collection":false,"v2":1}"#
        let v = try dec(UhiRequests.Request.self, j)
        XCTAssertTrue(UhiRequests.isInAppointments(v))
        XCTAssertEqual(UhiRequests.amountLine(v), "₹500")
        XCTAssertEqual(UhiRequests.payment(v), .init(text: "Paid online", tone: .success))
    }

    func testUhiRequestsAmbulanceNotInAppointmentsAndFallbackAmount() throws {
        let amb = try dec(UhiRequests.Request.self, uhiAmb)
        XCTAssertFalse(UhiRequests.isInAppointments(amb))
        XCTAssertEqual(UhiRequests.amountLine(amb), "Fee set at the hospital")
    }

    func testUhiRequestsApiListAcceptAndDecline() async throws {
        MockHTTP.stub(200, "[\(uhiAmb)]")
        let w = try await uhi.list(.waiting)
        XCTAssertEqual(w.count, 1)
        XCTAssertEqual(MockHTTP.last?.query, "state=pending")
        _ = try await uhi.list(.all)
        XCTAssertNil(MockHTTP.last?.query)
        MockHTTP.stub(200, uhiAmb)
        let ids = [try await uhi.accept("r1").id, try await uhi.decline("r1", reason: "F").id]
        XCTAssertEqual(ids, ["r1", "r1"])
    }

    func testAbdmRecordsStatusPurposeHiTypeFallbacks() {
        let st = AbdmRecords.status("future_state")
        XCTAssertEqual(st, .init(label: "future state", tone: .neutral, hint: ""))
        XCTAssertEqual(AbdmRecords.purposeLabel("BTG"), "Break the glass (emergency)")
        XCTAssertEqual(AbdmRecords.hiTypeLabel("Prescription"), "Prescription")
        XCTAssertEqual(AbdmRecords.hiTypeLabel(nil), "Record")
        XCTAssertEqual(AbdmRecords.hiTypeLabel("CustomType"), "CustomType")
    }

    func testAbdmRecordsCanRaiseAndErasedClamp() throws {
        let ok = AbdmRecords.PatientView(
            configured: true, blockedReason: nil, requests: [], records: [])
        let cr = try dec(AbdmRecords.ConsentRequest.self, crJson)
        XCTAssertTrue(AbdmRecords.canRaise(ok, holdsRequest: true))
        XCTAssertFalse(AbdmRecords.canRaise(ok, holdsRequest: false))
        XCTAssertEqual(AbdmRecords.erased(cr), 0)
    }

    func testAbdmRecordsApiRoutesAndFhirBundleDecoding() async throws {
        MockHTTP.stub(200, #"{"configured":true,"requests":[\#(crJson)],"records":[],"v2":1}"#)
        let view = try await records.patientView("p1")
        XCTAssertEqual(view.requests.count, 1)
        MockHTTP.stub(200, crJson)
        let q = AbdmRecords.NewRequest(
            purposeCode: "CAREMGT", hiTypes: [], dateFrom: "", dateTo: "", dataEraseAt: "")
        let ids = [try await records.raise("p1", q).id, try await records.checkStatus("cr1").id]
        XCTAssertEqual(ids, ["cr1", "cr1"])
        let rr =
            #"{"id":"rr1","patient_id":"p1","source_hip_id":"H1","received_at":"","erase_at":"","bundle":{"resourceType":"Bundle"},"v2":1}"#
        MockHTTP.stub(200, rr)
        let rec = try await records.record("rr1")
        XCTAssertEqual(rec.bundle["resourceType"], .string("Bundle"))
    }
}
