import { assertEquals } from "jsr:@std/assert@1";
import { bridgeActor, claimedRole, constantTimeEqual, verifiedBridgeActor } from "./admin_bridge.ts";

Deno.test("constantTimeEqual: like og ulike strenger", () => {
  assertEquals(constantTimeEqual("abc", "abc"), true);
  assertEquals(constantTimeEqual("abc", "abd"), false);
  assertEquals(constantTimeEqual("abc", "abcd"), false);
  assertEquals(constantTimeEqual("", ""), true);
});

Deno.test("bridgeActor: en vanlig bruker-JWT er ikke broen", () => {
  assertEquals(bridgeActor("eyJbruker", "eyJservice", "embrik@x.no"), { kind: "not_bridge" });
});

Deno.test("bridgeActor: uten nøkkel i miljøet slipper ingen gjennom", () => {
  assertEquals(bridgeActor("eyJservice", undefined, "embrik@x.no"), { kind: "not_bridge" });
  assertEquals(bridgeActor("", "", "embrik@x.no"), { kind: "not_bridge" });
});

Deno.test("bridgeActor: riktig nøkkel uten navn nektes", () => {
  assertEquals(bridgeActor("eyJservice", "eyJservice", null), { kind: "missing_actor" });
  assertEquals(bridgeActor("eyJservice", "eyJservice", "   "), { kind: "missing_actor" });
});

Deno.test("bridgeActor: riktig nøkkel med navn gir navnet merket med admin.garnly.no", () => {
  assertEquals(bridgeActor("eyJservice", "eyJservice", " embrik@x.no "), {
    kind: "ok",
    actor: "embrik@x.no (admin.garnly.no)",
  });
});

const jwt = (role: string) => `h.${btoa(JSON.stringify({ role })).replace(/=+$/, "")}.s`;

Deno.test("claimedRole: leser rollen, og tåler tull", () => {
  assertEquals(claimedRole(jwt("service_role")), "service_role");
  assertEquals(claimedRole("sb_secret_abc"), null);
  assertEquals(claimedRole("a.%%%.c"), null);
});

Deno.test("verifiedBridgeActor: den eldre nøkkelen godtas når databasen godtar den", async () => {
  const t = jwt("service_role");
  assertEquals(await verifiedBridgeActor(t, "sb_secret_x", "Embrik", () => Promise.resolve(true)), {
    kind: "ok",
    actor: "Embrik (admin.garnly.no)",
  });
  assertEquals(await verifiedBridgeActor(t, "sb_secret_x", "", () => Promise.resolve(true)), { kind: "missing_actor" });
});

Deno.test("verifiedBridgeActor: forfalsket nøkkel, bruker og anon nektes", async () => {
  let asked = 0;
  const yes = () => Promise.resolve(++asked > 0);
  assertEquals(await verifiedBridgeActor(jwt("service_role"), "sb_secret_x", "E", () => Promise.resolve(false)), { kind: "not_bridge" });
  // En butikkbruker som er Garnly-admin får også true fra databasen. Rollen stopper henne før det spørres.
  assertEquals(await verifiedBridgeActor(jwt("authenticated"), "sb_secret_x", "E", yes), { kind: "not_bridge" });
  assertEquals(await verifiedBridgeActor(jwt("anon"), "sb_secret_x", "E", yes), { kind: "not_bridge" });
  assertEquals(asked, 0);
});
