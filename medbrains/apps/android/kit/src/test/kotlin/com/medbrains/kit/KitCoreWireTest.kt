package com.medbrains.kit

import java.time.Instant
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Core kit contracts: identity permissions, login/sign-in decoding, errors, pinning, time. */
class KitCoreWireTest {
    private val json = Json { ignoreUnknownKeys = true }

    /** Builds a synthetic identity with a role and permission list. */
    private fun identity(role: String?, permissions: List<String> = emptyList()) =
        TenantIdentity("t1", "u1", "alice", "Alice", role, permissions, emptyList())

    @Test fun tenantIdentityBypassRolesHoldEveryPermission() {
        for (role in listOf("super_admin", "hospital_admin")) {
            val who = identity(role)
            assertTrue(who.isBypassRole)
            assertTrue(who.can("any.code") && who.canAny(emptyList()) && who.canAny(listOf("x")))
        }
    }

    @Test fun tenantIdentityStandardAndNullRolesCheckExplicitPermissions() {
        val nurse = identity("nurse", listOf("opd.view", "vitals.write"))
        assertFalse(nurse.isBypassRole)
        assertTrue(nurse.can("opd.view") && nurse.canAny(listOf("billing.void", "vitals.write")))
        assertFalse(nurse.can("billing.void") || nurse.canAny(listOf("billing.void")))
        assertFalse(nurse.canAny(emptyList()) || identity(null).can("opd.view"))
    }

    @Test fun readLoginAnswerHandlesFalseFlagAndBackwardCompatDefaults() {
        val raw = """{"hospital_required":false,"token":"jwt-1","future_key":1,""" +
            """"user":{"id":"u1","tenant_id":"t1","username":"n","full_name":"N","x":1}}"""
        val signedIn = readLoginAnswer(json, json.decodeFromString<JsonObject>(raw))
        val session = (signedIn as LoginAnswer.SignedIn).session
        assertEquals("jwt-1", session.token)
        assertNull(session.refresh_token)
        assertTrue(session.permissions.isEmpty() && session.department_ids.isEmpty())
        assertNull(session.user.role)
    }

    @Test fun signInOptionsDecodesWithEmptyProvidersAndUnknownFields() {
        val minRaw = """{"code":"HOSPA","name":"City","password":true,"unknown":1}"""
        val min = json.decodeFromString(SignInOptions.serializer(), minRaw)
        assertTrue(min.password && min.providers.isEmpty())
        val ssoRaw = """{"code":"HOSPB","name":"Metro","password":false,""" +
            """"providers":[{"id":"p1","name":"MS","protocol":"oidc"}]}"""
        val sso = json.decodeFromString(SignInOptions.serializer(), ssoRaw)
        assertFalse(sso.password)
        assertEquals("oidc", sso.providers.single().protocol)
    }

    @Test fun apiErrorStepUpRequiresBoth403AndStepUpCode() {
        assertTrue(ApiError(403, "Re-auth", "step_up_required").isStepUpRequired)
        assertFalse(ApiError(401, "Re-auth", "step_up_required").isStepUpRequired)
        assertFalse(ApiError(403, "Denied", null).isStepUpRequired)
        assertFalse(ApiError(403, "Denied", "forbidden").isStepUpRequired)
    }

    @Test fun readApiErrorPrefersDetailFallsBackToErrorAndHttpStatus() {
        val d = readApiError(json, """{"error":"bad_req","detail":"Missing dose","x":1}""", 400)
        assertEquals(Triple(400, "Missing dose", "bad_req"), Triple(d.status, d.message, d.code))
        val c = readApiError(json, """{"error":"rate_limited"}""", 429)
        assertEquals("rate_limited" to "rate_limited", c.message to c.code)
        val m = readApiError(json, "", 503)
        assertEquals("HTTP 503" to null, m.message to m.code)
    }

    @Test fun bindingPinnedClientAppliesSpkiPinOnlyWhenPresent() {
        val spki = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
        val pinned = BindingApi.pinnedClient("https://hims.example.in", spki)
        assertEquals(10_000 to 20_000, pinned.connectTimeoutMillis to pinned.readTimeoutMillis)
        val pin = pinned.certificatePinner.pins.single()
        assertEquals("hims.example.in" to "sha256/$spki", pin.pattern to pin.toString())
        val plain = BindingApi.pinnedClient("http://10.0.2.2:3000", null)
        assertTrue(plain.certificatePinner.pins.isEmpty())
    }

    @Test fun remoteStateAndIsNotAvailableSeparateOutagesFromRefusals() {
        assertNull(RemoteState.Loading.value ?: RemoteState.Failed("outage").value)
        assertEquals("ok", RemoteState.Loaded("ok").value)
        assertTrue(isNotAvailable(403) && isNotAvailable(404))
        assertFalse(isNotAvailable(401) || isNotAvailable(500) || isNotAvailable(null))
    }

    @Test fun serverTimeParsesFormatsAndHandlesInvalidInputs() {
        val instant = ServerTime.parse("2026-11-09T14:05:30.250+05:30")
        assertEquals(Instant.parse("2026-11-09T08:35:30.250Z"), instant)
        assertEquals("2026-11-09T08:35:30.250Z", ServerTime.format(instant!!))
        assertNull(ServerTime.parse(null) ?: ServerTime.parse("not-a-timestamp"))
        assertEquals("9 Nov 2026", ServerTime.day("2026-11-09"))
        assertEquals("—" to "—", ServerTime.day(null) to ServerTime.day("09-11-2026"))
        assertEquals("—" to "—", ServerTime.short(null) to ServerTime.dateOf("bad"))
        assertNotEquals("—", ServerTime.short("2026-11-09T08:35:30Z"))
        assertNotEquals("—", ServerTime.dateOf("2026-11-09T08:35:30Z"))
    }

    @Test fun abdmEndpointsBuildExactRoutePaths() {
        assertEquals("/api/abdm/abha/verifications/v1/otp", AbdmEndpoint.verification("v1", "otp"))
        assertEquals("/api/abdm/abha/enrolments/e1/otp", AbdmEndpoint.enrolment("e1", "otp"))
        assertEquals("/api/abdm/scan-share/s1/complete", AbdmEndpoint.share("s1", "complete"))
    }
}
