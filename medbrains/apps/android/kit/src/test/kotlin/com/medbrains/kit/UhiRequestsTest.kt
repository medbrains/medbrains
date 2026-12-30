package com.medbrains.kit

import com.medbrains.kit.UhiRequests as Uhi
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** UHI request labels, permission gates, payment/refund logic, formatting, and wire decoding. */
class UhiRequestsTest {
    private val json = Json { ignoreUnknownKeys = true }

    /** Builds a synthetic UHI request with overrides for rule assertions. */
    private fun req(
        service: String = Uhi.Service.AMBULANCE,
        state: String = Uhi.PENDING,
        aptId: String? = null,
        payType: String? = null,
        payStatus: String? = null,
        amount: String? = null,
        home: Boolean = false
    ) = Uhi.Request(
        "uhi-1", service, state, null, null, null, "", aptId, null, null, null, null,
        "2026-06-10T10:00:00Z", payType, payStatus, amount, null, emptyList(), home
    )

    /** Builds a synthetic staff identity with a role and permission list. */
    private fun staff(role: String? = "desk", vararg perms: String) =
        TenantIdentity("t1", "u1", "staff", "Staff", role, perms.toList(), emptyList())

    @Test fun serviceLabelMapsAllKnownServicesAndFallsBack() {
        val cases = listOf(Uhi.Service.TELECONSULTATION to "Teleconsultation") +
            listOf(Uhi.Service.VISIT to "Visit", Uhi.Service.LAB_TESTS to "Lab tests") +
            listOf(Uhi.Service.AMBULANCE to "Ambulance", Uhi.Service.BLOOD_BANK to "Blood") +
            listOf("home_nursing" to "home_nursing")
        cases.forEach { (svc, label) -> assertEquals(label, Uhi.serviceLabel(svc)) }
    }

    @Test fun stateMapsAllKnownStatesWithTonesAndFallsBack() {
        val held = Uhi.Label("Held — waiting for payment", Tone.Warning)
        assertEquals(held, Uhi.state(Uhi.AWAITING_PAYMENT))
        val tones = listOf(Uhi.PENDING to Tone.Warning, "confirmed" to Tone.Success) +
            listOf("declined" to Tone.Danger, "cancelled" to Tone.Neutral) +
            listOf("expired" to Tone.Neutral)
        tones.forEach { (s, t) -> assertEquals(s, t, Uhi.state(s).tone) }
        assertEquals(Uhi.Label("custom", Tone.Neutral), Uhi.state("custom"))
    }

    @Test fun acceptLabelUsesServiceSpecificCopyAndDefault() {
        assertEquals("Accept and dispatch", Uhi.acceptLabel(Uhi.Service.AMBULANCE))
        assertEquals("Accept and order the tests", Uhi.acceptLabel(Uhi.Service.LAB_TESTS))
        assertEquals("Accept", Uhi.acceptLabel(Uhi.Service.BLOOD_BANK))
        assertEquals("Accept", Uhi.acceptLabel("other"))
    }

    @Test fun isInAppointmentsMatchesOnlyConsultationsWithAppointmentId() {
        assertTrue(Uhi.isInAppointments(req(Uhi.Service.TELECONSULTATION, aptId = "a1")))
        assertTrue(Uhi.isInAppointments(req(Uhi.Service.VISIT, aptId = "a2")))
        assertFalse(Uhi.isInAppointments(req(Uhi.Service.TELECONSULTATION, aptId = null)))
        assertFalse(Uhi.isInAppointments(req(Uhi.Service.LAB_TESTS, aptId = "a3")))
    }

    @Test fun mayAnswerChecksIdentityRespondPermissionAndPendingState() {
        val amb = req(Uhi.Service.AMBULANCE)
        val full = staff("desk", Uhi.Permission.RESPOND, Uhi.Permission.DISPATCH_AMBULANCE)
        assertFalse(Uhi.mayAnswer(amb, null))
        assertFalse(Uhi.mayAnswer(amb, staff("desk", Uhi.Permission.DISPATCH_AMBULANCE)))
        assertFalse(Uhi.mayAnswer(req(state = "confirmed"), full))
        assertFalse(Uhi.mayAnswer(req(state = Uhi.AWAITING_PAYMENT), full))
        assertTrue(Uhi.mayAnswer(amb, full))
    }

    @Test fun mayAnswerEnforcesPerServiceAndHomeCollectionPermissions() {
        val (r, order) = Uhi.Permission.RESPOND to Uhi.Permission.ORDER_LAB
        val blood = req(Uhi.Service.BLOOD_BANK)
        assertFalse(Uhi.mayAnswer(blood, staff("desk", r)))
        assertTrue(Uhi.mayAnswer(blood, staff("desk", r, Uhi.Permission.ISSUE_BLOOD)))
        val (clinic, home) = req(Uhi.Service.LAB_TESTS) to req(Uhi.Service.LAB_TESTS, home = true)
        assertTrue(Uhi.mayAnswer(clinic, staff("lab", r, order)))
        assertFalse(Uhi.mayAnswer(home, staff("lab", r, order)))
        assertTrue(Uhi.mayAnswer(home, staff("lab", r, order, Uhi.Permission.BOOK_COLLECTION)))
    }

    @Test fun mayAnswerNeverAllowsConsultationsEvenForBypassRole() {
        val admin = staff("hospital_admin")
        assertTrue(Uhi.mayAnswer(req(Uhi.Service.AMBULANCE), admin))
        assertFalse(Uhi.mayAnswer(req(Uhi.Service.TELECONSULTATION), admin))
        assertFalse(Uhi.mayAnswer(req(Uhi.Service.VISIT), admin))
    }

    @Test fun paymentDistinguishesPaidRefundDueOnlineAndHospitalPay() {
        assertNull(Uhi.payment(req(payType = null)))
        val paid = req(state = "confirmed", payType = "ON-ORDER", payStatus = "PAID")
        val refund = Uhi.Label("Paid — refund due", Tone.Danger)
        listOf("cancelled", "expired", "declined").forEach { s ->
            assertEquals(refund, Uhi.payment(paid.copy(state = s)))
        }
        assertEquals(Uhi.Label("Paid online", Tone.Success), Uhi.payment(paid))
        val unpaid = req(payType = "ON-ORDER", payStatus = "NOT-PAID")
        assertEquals(Uhi.Label("Not paid yet", Tone.Warning), Uhi.payment(unpaid))
        val offline = req(payType = "POST-FULFILLMENT", payStatus = "NOT-PAID")
        assertEquals(Uhi.Label("Pay at the hospital", Tone.Neutral), Uhi.payment(offline))
    }

    @Test fun amountLineAndDeclineReasonHandleNullAndBlankInputs() {
        assertEquals("\u20B9500", Uhi.amountLine(req(amount = "500")))
        assertEquals("Fee set at the hospital", Uhi.amountLine(req(amount = null)))
        assertNull(Uhi.declineReason("   "))
        assertEquals("No ambulance free", Uhi.declineReason("  No ambulance free  "))
    }

    @Test fun requestDecodesMinimalPayloadAndIgnoresUnknownFields() {
        val raw = """{"id":"u9","service":"lab_tests","state":"pending",""" +
            """"updated_at":"t","future":{"ok":true}}"""
        val decoded = json.decodeFromString(Uhi.Request.serializer(), raw)
        assertEquals("u9", decoded.id)
        assertEquals("", decoded.summary)
        assertTrue(decoded.lab_order_ids.isEmpty() && !decoded.home_collection)
    }
}
