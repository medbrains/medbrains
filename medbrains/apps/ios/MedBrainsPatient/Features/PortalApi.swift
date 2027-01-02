import Foundation
import MedBrainsKit

// The patient portal — the only endpoints this app calls. Every read is
// subject-locked at the backend: the patient comes from the token, so there is
// no id to pass and none to get wrong. Wire shapes mirror
// crates/medbrains-server/src/routes/portal.rs.

/// A sign-in's answer: the session, or — when a family shares the mobile —
/// who to choose between, asked again with the chosen `patientId`.
struct PortalSignIn: Decodable, Sendable {
    let token: String?
    let patientId: String?
    let tenantId: String?
    let choose: [PortalPerson]?
}

/// Somebody a shared mobile belongs to: enough to pick themselves.
struct PortalPerson: Decodable, Identifiable, Sendable {
    let id: String
    let name: String
    let birthYear: Int?
}

struct PortalAppointment: Decodable, Identifiable, Sendable {
    let id: String
    let appointmentDate: String
    let status: String
    let departmentName: String?
}

struct PortalLabReport: Decodable, Sendable {
    let orderId: String
    let testName: String
    let parameterName: String
    let value: String
    let unit: String?
    let normalRange: String?
    let flag: String?
    let reportedAt: String
}

struct PortalPrescriptionItem: Decodable, Sendable {
    let prescriptionId: String
    let drugName: String
    let dosage: String
    let frequency: String
    let duration: String
    let buyOutside: Bool
    let prescribedAt: String

    private enum CodingKeys: String, CodingKey {
        case prescriptionId, drugName, dosage, frequency, duration, buyOutside, prescribedAt
    }

    /// Decodes a portal prescription line, defaulting `buyOutside` to `false` when omitted.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        prescriptionId = try c.decode(String.self, forKey: .prescriptionId)
        drugName = try c.decode(String.self, forKey: .drugName)
        dosage = try c.decode(String.self, forKey: .dosage)
        frequency = try c.decode(String.self, forKey: .frequency)
        duration = try c.decode(String.self, forKey: .duration)
        buyOutside = try c.decodeIfPresent(Bool.self, forKey: .buyOutside) ?? false
        prescribedAt = try c.decode(String.self, forKey: .prescribedAt)
    }
}

struct PortalInvoice: Decodable, Identifiable, Sendable {
    let id: String
    let invoiceNumber: String
    let status: String
    let totalAmount: String
    let paidAmount: String
    let balanceDue: String
    let createdAt: String
}

/// A refill the patient asked for; the doctor's note shows when declined.
struct PortalRefillRequest: Decodable, Sendable {
    let id: String
    let prescriptionId: String
    let status: String
    let decisionNote: String?
    let createdAt: String
}

/// A recent prescription and what asking for a refill of it would do.
struct PortalRefill: Decodable, Identifiable, Sendable {
    let prescriptionId: String
    let prescribedAt: String
    let doctorName: String?
    let drugs: [String]
    let refillsLeft: Int
    let validUntil: String?
    /// "pharmacy" or "doctor"; nil when a request can't be made now.
    let goesTo: String?
    /// What happens if they ask, or why they can't.
    let message: String
    let latestRequest: PortalRefillRequest?

    var id: String { prescriptionId }
}

private struct RefillAsk: Encodable {
    let note: String?
    /// Home delivery; nil for pickup at the pharmacy.
    let delivery: HomeDelivery.Choice?
}

struct PortalSavedAddress: Decodable, Sendable {
    let label: String
    let address: String
    let pincode: String?
}

/// What the patient may choose for a refill of one prescription; the server decides.
struct PortalDeliveryOffer: Decodable, Sendable {
    let available: Bool
    /// Why home delivery isn't offered, in the patient's words.
    let reason: String?
    let payments: [String]
    let addresses: [PortalSavedAddress]
    let contactPhone: String
    let deliveryFee: String
    let slots: [String]
}

/// A delivery the patient asked for. Never carries the runner's phone.
struct PortalDelivery: Decodable, Identifiable, Sendable {
    let id: String
    /// The prescription refilled; nil for a storefront order.
    let prescriptionId: String?
    let drugs: [String]
    let stage: String
    let address: String?
    let preferredSlot: String?
    let payment: String?
    let requestedAt: String
    let preparedAt: String?
    let dispatchedAt: String?
    let deliveredAt: String?
    let note: String?
    let carrier: String?
    let trackingRef: String?
    let amountDue: String?
    let payAmount: String?
    let paymentUrl: String?
    /// The code to give the runner, only while it is on its way.
    let handoverCode: String?
}

/// What the tenant has licensed for this patient, beyond their record.
struct PortalEntitlements: Decodable, Sendable {
    let companion: Bool
}

/// One decision on the patient's DPDP consent ledger; the newest is current.
struct DpdpConsentRecord: Decodable, Sendable {
    let purposes: [String]
    let noticeLanguage: String?
    let source: String
    let createdAt: String
}

struct PatientDpdpConsent: Decodable, Sendable {
    let noticeVersion: String
    let purposes: [String]
    let history: [DpdpConsentRecord]
}

/// A request the patient made under the DPDP Act, and its answer.
struct PrivacyRequestRow: Decodable, Identifiable, Sendable {
    let id: String
    let requestType: String
    let details: String
    let dueAt: String
    let status: String
    let decision: String?
}

struct HeldData: Decodable, Sendable {
    let category: String
    let count: Int
}

struct PatientDataSummary: Decodable, Sendable {
    let held: [HeldData]
    let staffWhoViewed: Int
    let insurers: [String]
}

/// The patient's privacy page: consent, their requests, what is held.
struct PortalPrivacy: Decodable, Sendable {
    let consent: PatientDpdpConsent
    let requests: [PrivacyRequestRow]
    let held: PatientDataSummary
}

struct DpdpConsentChoice: Encodable, Sendable {
    let noticeVersion: String
    let noticeLanguage: String
    let purposes: [String]
}

struct PrivacyRequestAsk: Encodable, Sendable {
    let requestType: String
    let details: String
    let nomineeName: String?
}

private struct HealthConsentAsk: Encodable { let source: HealthDataSource; let dataType: HealthDataKind; let granted: Bool }
private struct HealthReadingsAsk: Encodable { let source: HealthDataSource; let readings: [HealthAppReading] }
private struct OtpRequest: Encodable { let tenantCode: String; let phone: String }
private struct OtpVerify: Encodable { let tenantCode: String; let phone: String; let code: String; let patientId: String? }

struct PortalApi: Sendable {
    let client: ApiClient

    /// Asks for a sign-in code. The reply is the same whether or not the number
    /// is registered, so this cannot be used to find out who is a patient here.
    func requestCode(tenantCode: String, phone: String) async throws {
        let _: Empty = try await client.request(.post, "/api/portal/auth/request-otp", body: OtpRequest(tenantCode: tenantCode, phone: phone))
    }

    func verifyCode(tenantCode: String, phone: String, code: String, patientId: String? = nil) async throws -> PortalSignIn {
        try await client.request(.post, "/api/portal/auth/verify", body: OtpVerify(tenantCode: tenantCode, phone: phone, code: code, patientId: patientId))
    }

    func appointments() async throws -> [PortalAppointment] { try await client.request(.get, "/api/portal/appointments") }
    /// Only verified results, and nothing carrying an unacknowledged critical alert — the backend applies both rules.
    func labReports() async throws -> [PortalLabReport] { try await client.request(.get, "/api/portal/lab-reports") }
    func prescriptions() async throws -> [PortalPrescriptionItem] { try await client.request(.get, "/api/portal/prescriptions") }
    func bills() async throws -> [PortalInvoice] { try await client.request(.get, "/api/portal/bills") }
    func refills() async throws -> [PortalRefill] { try await client.request(.get, "/api/portal/refills") }
    /// The server decides where it goes and refuses, with the reason, when it can't be asked for.
    func requestRefill(prescriptionId: String, delivery: HomeDelivery.Choice? = nil) async throws -> PortalRefillRequest {
        try await client.request(.post, "/api/portal/prescriptions/\(prescriptionId)/refill-request", body: RefillAsk(note: nil, delivery: delivery))
    }
    /// Home delivery or not for this prescription, the ways to pay, saved addresses.
    func deliveryOptions(prescriptionId: String) async throws -> PortalDeliveryOffer {
        try await client.request(.get, "/api/portal/prescriptions/\(prescriptionId)/delivery-options")
    }
    /// The patient's own deliveries, newest first.
    func deliveries() async throws -> [PortalDelivery] { try await client.request(.get, "/api/portal/deliveries") }
    func entitlements() async throws -> PortalEntitlements { try await client.request(.get, "/api/portal/entitlements") }
    func privacy() async throws -> PortalPrivacy { try await client.request(.get, "/api/portal/privacy") }
    /// The patient's own record as a FHIR R4 bundle, as the server sent it.
    func exportRecord() async throws -> Data { try await client.download("/api/portal/privacy/export") }
    /// The patient's own change of mind — a new decision on the ledger.
    func setConsent(_ choice: DpdpConsentChoice) async throws -> PatientDpdpConsent {
        try await client.request(.put, "/api/portal/dpdp-consent", body: choice)
    }
    /// The patient's sharing choices for Apple Health readings.
    func healthData() async throws -> HealthDataSharing { try await client.request(.get, "/api/portal/health-data") }
    func setHealthConsent(kind: HealthDataKind, granted: Bool) async throws -> HealthDataSharing {
        try await client.request(.put, "/api/portal/health-data/consent", body: HealthConsentAsk(source: .healthkit, dataType: kind, granted: granted))
    }
    /// Shared as patient-reported; the server checks each kind was agreed to.
    func shareHealthReadings(_ readings: [HealthAppReading]) async throws -> HealthReadingsResult {
        try await client.request(.post, "/api/portal/health-data/readings", body: HealthReadingsAsk(source: .healthkit, readings: readings))
    }
    /// Answered within 90 days; the server applies the same rules as the desk.
    func makePrivacyRequest(_ ask: PrivacyRequestAsk) async throws -> PrivacyRequestRow {
        try await client.request(.post, "/api/portal/privacy-requests", body: ask)
    }
}
