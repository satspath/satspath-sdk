// The host supplies its trusted relay reader and signature verifiers.
// A relay never selects another endpoint, signer or payment destination.
export async function resolveNostrAlias({
  alias,
  identityPin,
  fetchImpl,
  readEvents,
  verifyEvent,
  verifySignedProfile,
  signal,
} = {}) {
  const fail = () => {
    throw new Error("Alias resolution failed");
  };
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const isHex = (v, n) =>
    typeof v === "string" && new RegExp(`^[0-9a-f]{${n}}$`).test(v);
  const isXOnly = (v) => isHex(v, 64) && !/^0+$/.test(v);
  const isCompressed = (v) =>
    typeof v === "string" && /^0[23][0-9a-f]{64}$/.test(v);
  const isPosInt = (v) => Number.isSafeInteger(v) && v > 0;
  const maxSkew = 300;
  const maxBody = 65536;
  const nameRe = /^[a-z0-9._-]{1,64}$/;
  const domainRe =
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
  try {
    if (typeof alias !== "string" || alias !== alias.toLowerCase()) fail();
    const parts = alias.split("@");
    if (parts.length !== 2) fail();
    const [name, domain] = parts;
    if (
      !nameRe.test(name) ||
      !domainRe.test(domain) ||
      alias.length > 254 ||
      name.startsWith(".") ||
      name.endsWith(".") ||
      name.includes("..") ||
      domain.endsWith(".localhost") ||
      signal?.aborted
    )
      fail();
    if (
      typeof readEvents !== "function" ||
      typeof verifyEvent !== "function" ||
      typeof verifySignedProfile !== "function"
    )
      fail();
    const now = Math.floor(Date.now() / 1000);
    if (!isPosInt(now)) fail();
    let pubkey;
    if (identityPin !== undefined && identityPin !== null) {
      if (!isXOnly(identityPin)) fail();
      pubkey = identityPin;
    } else {
      if (typeof fetchImpl !== "function") fail();
      const url = `https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(name)}`;
      const res = await fetchImpl(url, {
        method: "GET",
        signal,
        cache: "no-store",
        referrerPolicy: "no-referrer",
        redirect: "error",
        credentials: "omit",
        headers: { accept: "application/json" },
      });
      const reader = res?.body?.getReader();
      if (!reader) fail();
      let raw = "",
        size = 0;
      try {
        if (
          res.ok !== true ||
          res.status !== 200 ||
          res.redirected === true ||
          (typeof res.url === "string" && res.url !== "" && res.url !== url) ||
          !/^application\/json(?:;|$)/i.test(res.headers?.get?.("content-type"))
        )
          fail();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBody) fail();
          raw += decoder.decode(value, { stream: true });
        }
        raw += decoder.decode();
      } finally {
        // Cancellation may wait for another consumer of a cloned response.
        void reader.cancel().catch(() => {});
      }
      if (typeof raw !== "string" || raw.length === 0 || raw.length > maxBody)
        fail();
      const doc = JSON.parse(raw);
      if (
        !isObj(doc) ||
        !isObj(doc.names) ||
        !Object.prototype.hasOwnProperty.call(doc.names, name)
      )
        fail();
      const resolved = doc.names[name];
      if (!isXOnly(resolved)) fail();
      pubkey = resolved;
    }
    const dTag = "satspath-profile:" + alias;
    const events = await readEvents({
      authors: [pubkey],
      kinds: [30078],
      "#d": [dTag],
      limit: 10,
    });
    if (!Array.isArray(events) || events.length === 0 || events.length > 10)
      fail();
    let winner = null;
    let maxTs = -1;
    let tie = false;
    for (const ev of events) {
      if (!isObj(ev)) continue;
      const {
        id,
        pubkey: evPk,
        created_at: ts,
        kind,
        tags: rawTags,
        content,
        sig,
      } = ev;
      if (!isHex(id, 64) || evPk !== pubkey || kind !== 30078) continue;
      if (!isPosInt(ts) || ts > now + maxSkew || !isHex(sig, 128)) continue;
      if (
        typeof content !== "string" ||
        content.length === 0 ||
        content.length > maxBody
      )
        continue;
      if (!Array.isArray(rawTags) || rawTags.length > 64) continue;
      const tags = [];
      let validTags = true;
      for (const t of rawTags) {
        if (!Array.isArray(t) || t.length > 16) {
          validTags = false;
          break;
        }
        const copy = Array.from(t);
        if (!copy.every((x) => typeof x === "string" && x.length <= 512)) {
          validTags = false;
          break;
        }
        tags.push(copy);
      }
      if (!validTags) continue;
      const dTags = tags.filter((t) => t[0] === "d");
      if (dTags.length !== 1 || dTags[0].length !== 2 || dTags[0][1] !== dTag)
        continue;
      const clean = {
        id,
        pubkey: evPk,
        created_at: ts,
        kind,
        tags,
        content,
        sig,
      };
      if ((await verifyEvent(clean)) !== true) continue;
      if (ts > maxTs) {
        maxTs = ts;
        winner = clean;
        tie = false;
      } else if (
        ts === maxTs &&
        (id !== winner.id || content !== winner.content)
      ) {
        tie = true;
      }
    }
    if (!winner || tie) fail();
    const checkedAt = Math.floor(Date.now() / 1000);
    const expTags = winner.tags.filter((t) => t[0] === "expiration");
    if (expTags.length > 1) fail();
    if (expTags.length === 1) {
      const et = expTags[0];
      if (
        et.length !== 2 ||
        !/^[1-9]\d*$/.test(et[1]) ||
        !isPosInt(Number(et[1])) ||
        Number(et[1]) <= checkedAt
      )
        fail();
    }
    if ((await verifySignedProfile(winner.content)) !== true || signal?.aborted)
      fail();
    const verifiedAt = Math.max(checkedAt, Math.floor(Date.now() / 1000));
    if (expTags.length && Number(expTags[0][1]) <= verifiedAt) fail();
    const envelope = JSON.parse(winner.content),
      p = envelope?.profile;
    if (
      !isObj(p) ||
      !isHex(envelope.signature, 128) ||
      p.alias !== alias ||
      !isCompressed(p.identity_pubkey) ||
      p.identity_pubkey.slice(2) !== pubkey ||
      p.revoked !== false ||
      p.pqc_required === true ||
      !isPosInt(p.updated_at) ||
      p.updated_at > winner.created_at + maxSkew ||
      !isPosInt(p.expires_at) ||
      p.expires_at <= Math.max(p.updated_at, verifiedAt) ||
      !Array.isArray(p.methods) ||
      !p.methods.length
    )
      fail();
    return Object.freeze({
      alias,
      pubkey,
      eventId: winner.id,
      content: winner.content,
      paymentAuthorized: false,
    });
  } catch {
    fail();
  }
}
