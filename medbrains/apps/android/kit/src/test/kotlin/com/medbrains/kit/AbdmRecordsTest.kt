package com.medbrains.kit

import com.medbrains.kit.AbdmRecords as Abdm
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** ABDM HIU consent request rules, facility grouping, validation, and wire decoding. */
class AbdmRecordsTest {
    private val json = Json { ignoreUnknownKeys = true }

    /** Builds a synthetic consent request for status and count assertions. */
    private fun consent(st: String = Abdm.AWAITING_PATIENT, rec: Int = 0, held: Int = 0) =
        Abdm.ConsentRequest(
            "r1", "CAREMGT", emptyList(), "2025-01-01T00:00:00Z", "2026-01-01T23:59:59Z",
            "2026-02-01T00:00:00Z", st, null, "Dr. Asha", "t1", "t2", null, rec, held
        )

    /** Builds a synthetic received record row for facility grouping checks. */
    private fun item(id: String, hip: String, name: String? = null) =
        Abdm.ReceivedRecordItem(id, "r1", null, "cc-$id", hip, name, null, null, "t", "e")

    @Test fun statusMapsKnownCodesAndFallsBackWithSpaces() {
        val cases = listOf("requested" to Tone.Info, Abdm.AWAITING_PATIENT to Tone.Info) +
            listOf("granted" to Tone.Success, "denied" to Tone.Danger, "revoked" to Tone.Warning) +
            listOf("expired" to Tone.Neutral, Abdm.FAILED to Tone.Danger)
        cases.forEach { (code, tone) -> assertEquals(code, tone, Abdm.status(code).tone) }
        assertEquals("Waiting for the patient", Abdm.status(Abdm.AWAITING_PATIENT).label)
        assertEquals(Abdm.Status("in progress", Tone.Neutral, ""), Abdm.status("in_progress"))
    }

    @Test fun purposeAndHiTypeLabelsFallbackGracefully() {
        assertEquals("Care management", Abdm.purposeLabel("CAREMGT"))
        assertEquals("Break the glass (emergency)", Abdm.purposeLabel("BTG"))
        assertEquals("CUSTOM", Abdm.purposeLabel("CUSTOM"))
        assertEquals("OP consultation", Abdm.hiTypeLabel("OPConsultation"))
        assertEquals("Immunisation", Abdm.hiTypeLabel("ImmunizationRecord"))
        assertEquals("Unknown" to "Record", Abdm.hiTypeLabel("Unknown") to Abdm.hiTypeLabel(null))
    }

    @Test fun isCheckableOnlyWhenAwaitingPatient() {
        assertTrue(Abdm.isCheckable(consent(Abdm.AWAITING_PATIENT)))
        val other = listOf("requested", "granted", "denied", "revoked", "expired", "failed")
        other.forEach { assertFalse(it, Abdm.isCheckable(consent(it))) }
    }

    @Test fun canRaiseRequiresPermissionAndNoBlockedReason() {
        val open = Abdm.PatientView(true, null)
        val blocked = Abdm.PatientView(true, "No ABHA")
        assertTrue(Abdm.canRaise(open, true))
        assertFalse(Abdm.canRaise(open, false) || Abdm.canRaise(blocked, true))
        assertFalse(Abdm.canRaise(blocked, false))
    }

    @Test fun erasedSubtractsHeldAndClampsAtZero() {
        assertEquals(3, Abdm.erased(consent(rec = 5, held = 2)))
        assertEquals(0, Abdm.erased(consent(rec = 3, held = 3)))
        assertEquals(0, Abdm.erased(consent(rec = 1, held = 4)))
    }

    @Test fun byFacilityGroupsInServerOrderAndFallsBackToId() {
        val groups = Abdm.byFacility(listOf(item("1", "hb", "C"), item("2", "ha"), item("3", "hb")))
        assertEquals(listOf("hb", "ha"), groups.map { it.id })
        assertEquals(listOf("C", "ha"), groups.map { it.name })
        assertEquals(listOf("1", "3"), groups[0].records.map { it.id })
        assertTrue(Abdm.byFacility(emptyList()).isEmpty())
    }

    @Test fun problemValidatesHiTypesAndDateRangeBoundaries() {
        val (d1, d2) = LocalDate.of(2026, 1, 1) to LocalDate.of(2026, 1, 2)
        val rx = setOf("Prescription")
        assertEquals("Choose at least one record type", Abdm.problem(emptySet(), d1, d2))
        assertEquals("The range ends before it starts", Abdm.problem(rx, d2, d1))
        assertNull(Abdm.problem(rx, d1, d1) ?: Abdm.problem(rx, d1, d2))
    }

    @Test fun newRequestSortsHiTypesAndFormatsWholeDayBounds() {
        val now = Instant.parse("2026-06-10T12:00:00Z")
        val (d1, d2) = LocalDate.of(2026, 6, 1) to LocalDate.of(2026, 6, 10)
        val hi = setOf("Prescription", "DiagnosticReport")
        val req = Abdm.newRequest("BTG", hi, d1, d2, 30, now, ZoneOffset.UTC)
        assertEquals(listOf("DiagnosticReport", "Prescription"), req.hi_types)
        assertEquals("2026-06-01T00:00:00Z" to "2026-06-10T23:59:59Z", req.date_from to req.date_to)
        assertEquals("2026-07-10T12:00:00Z", req.data_erase_at)
    }

    @Test fun patientViewAndRecordDecodeMinimalAndUnknownFields() {
        val raw = """{"configured":true,"future":42,"requests":[{"id":"r1",""" +
            """"purpose_code":"CAREMGT","date_from":"a","date_to":"b","data_erase_at":"c",""" +
            """"status":"granted","requester_name":"Dr","requested_at":"t1","status_at":"t2"}]}"""
        val view = json.decodeFromString(Abdm.PatientView.serializer(), raw)
        assertTrue(view.configured && view.records.isEmpty())
        assertEquals(emptyList<String>(), view.requests.single().hi_types)
        val recRaw = """{"id":"rec1","patient_id":"p1","source_hip_id":"h1",""" +
            """"received_at":"a","erase_at":"b","bundle":{"resourceType":"Bundle"},"x":1}"""
        val rec = json.decodeFromString(Abdm.ReceivedRecord.serializer(), recRaw)
        assertNull(rec.hi_type)
        assertNotNull(rec.bundle)
    }
}
