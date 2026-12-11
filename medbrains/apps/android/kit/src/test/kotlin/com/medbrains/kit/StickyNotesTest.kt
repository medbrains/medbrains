package com.medbrains.kit

import com.medbrains.kit.StickyNotes as Notes
import java.time.Instant
import java.time.ZoneOffset
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Sticky-notes filtering, system restrictions, moderation, validation, expiry, and wire JSON. */
class StickyNotesTest {
    private val json = Json { ignoreUnknownKeys = true }

    /** Builds a synthetic note with overrides for permission and filter tests. */
    private fun note(
        id: String = "n1",
        shareId: String? = null,
        sys: Boolean = false,
        auto: Boolean = false,
        resolved: String? = null,
        shares: List<Notes.Share> = emptyList()
    ) = Notes.Note(
        id, "Check labs", Notes.DEFAULT_COLOUR, false, null, "u1", "Nurse", "t1", "t1",
        shareId, shares, sys, null, false, auto, resolved
    )

    @Test fun listKeyPrefersShareIdOverNoteId() {
        assertEquals("n1", note(id = "n1", shareId = null).listKey)
        assertEquals("s9", note(id = "n1", shareId = "s9").listKey)
    }

    @Test fun filterSplitsActiveAndResolvedNotes() {
        val list = listOf(note(id = "a"), note(id = "r", resolved = "2026-06-02T09:00:00Z"))
        assertEquals(listOf("a"), Notes.filter(list, Notes.Filter.Active).map { it.id })
        assertEquals(listOf("r"), Notes.filter(list, Notes.Filter.Resolved).map { it.id })
    }

    @Test fun actionsBlockEditingAndSharingOnSystemNotes() {
        assertEquals(Notes.Actions(true, true, false), Notes.actions(note()))
        val sys = note(sys = true, auto = true)
        assertEquals(Notes.Actions(false, false, true), Notes.actions(sys))
        assertFalse(Notes.actions(sys.copy(resolved_at = "t2")).canToggleAutoResolve)
    }

    @Test fun removeLabelDistinguishesSystemAndUserNotes() {
        assertEquals("Dismiss note", Notes.removeLabel(note(sys = true)))
        assertEquals("Delete note", Notes.removeLabel(note(sys = false)))
    }

    @Test fun canTakeOffRequiresShareAndModeratorOrAuthor() {
        assertFalse(Notes.canTakeOff(note(shareId = null), true, "u1"))
        val shared = note(shareId = "sh1")
        assertTrue(Notes.canTakeOff(shared, true, "u2") && Notes.canTakeOff(shared, false, "u1"))
        assertFalse(Notes.canTakeOff(shared, false, "u2") || Notes.canTakeOff(shared, false, null))
    }

    @Test fun problemRejectsBlankOverLimitAndNonFutureExpiry() {
        val now = Instant.parse("2026-06-10T10:00:00Z")
        val (never, onDate) = Notes.Clear.Never to Notes.Clear.OnDate
        assertEquals("Write something first", Notes.problem("   ", never, null, now))
        assertNull(Notes.problem(" " + "a".repeat(1000) + " ", never, null, now))
        val over = Notes.problem("a".repeat(1001), never, null, now)
        assertEquals("Keep it under 1000 characters", over)
        listOf(null, now, now.minusSeconds(1)).forEach { bad ->
            assertEquals("Pick a time in the future", Notes.problem("ok", onDate, bad, now))
        }
        assertNull(Notes.problem("ok", onDate, now.plusSeconds(1), now))
    }

    @Test fun expiresAtCoversAllClearPolicies() {
        val now = Instant.parse("2026-06-10T10:00:00Z")
        val target = Instant.parse("2026-06-15T08:30:00Z")
        val utc = ZoneOffset.UTC
        val eod = Notes.expiresAt(Notes.Clear.EndOfToday, null, now, utc)
        assertNull(Notes.expiresAt(Notes.Clear.Never, target, now, utc))
        assertEquals("2026-06-10T18:00:00Z", Notes.expiresAt(Notes.Clear.Shortly, null, now, utc))
        assertEquals("2026-06-10T23:59:00Z", eod)
        assertEquals("2026-06-15T08:30:00Z", Notes.expiresAt(Notes.Clear.OnDate, target, now, utc))
        assertNull(Notes.expiresAt(Notes.Clear.OnDate, null, now, utc))
    }

    @Test fun draftTrimsBodyAndComputesExpiry() {
        val now = Instant.parse("2026-06-10T10:00:00Z")
        val d = Notes.draft("  Call ICU  ", "blue", true, Notes.Clear.Shortly, null, now)
        assertEquals(Notes.Draft("Call ICU", "blue", true, "2026-06-10T18:00:00Z"), d)
    }

    @Test fun toneAndShareIdsMapColoursAndRecipients() {
        val tones = listOf("blue" to Tone.Info, "green" to Tone.Success, "pink" to Tone.Danger) +
            listOf("yellow" to Tone.Warning, "gray" to Tone.Neutral, "other" to Tone.Neutral)
        tones.forEach { (c, t) -> assertEquals(c, t, Notes.tone(c)) }
        val shares = listOf(
            Notes.Share("s1", department_id = "d1", label = "ICU"),
            Notes.Share("s2", user_id = "u2", label = "Dr. Rao"),
            Notes.Share("s3", department_id = "d2", user_id = "u2", label = "Both")
        )
        assertEquals(setOf("d1", "d2") to setOf("u2"), Notes.shareIds(note(shares = shares)))
    }

    @Test fun listingDecodesWithDefaultsAndUnknownServerFields() {
        val raw = """{"mine":[{"id":"n1","body":"Hi","colour":"yellow","author_id":"u1",""" +
            """"author_name":"A","created_at":"t1","updated_at":"t1","future":1}],"extra":true}"""
        val listing = json.decodeFromString(Notes.Listing.serializer(), raw)
        assertEquals(1, listing.mine.size)
        assertFalse(listing.mine[0].pinned || listing.mine[0].is_system || listing.can_moderate)
        assertTrue(listing.boards.isEmpty())
    }
}
