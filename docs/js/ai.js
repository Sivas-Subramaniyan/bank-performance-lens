// Optional Gemini layer. The key lives only in this browser (localStorage) and is sent only to Google.
// Gemini does two things: read a free-text question into a plan, and write the summary of the engine's facts.
// It never produces a number: every figure comes from the engine.

const API = "https://generativelanguage.googleapis.com/v1beta";
const store = { get: k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* private window */ } } };

export const ai = {
  get key() { return store.get("lens.gemini.key"); },
  get model() { return store.get("lens.gemini.model"); },
  save(key, model) { store.set("lens.gemini.key", key.trim()); store.set("lens.gemini.model", model); },
  clear() { store.set("lens.gemini.key", ""); store.set("lens.gemini.model", ""); },
  get ready() { return !!(this.key && this.model); },

  // text models that can generate content, newest "flash" first
  async listModels(key) {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key.trim() } });
    if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? "Google rejected this key. Check it and try again." : `Google returned ${r.status}.`);
    const { models = [] } = await r.json();
    const ver = n => parseFloat((n.match(/gemini-(\d+(\.\d+)?)/) || [])[1] || 0);
    return models.filter(m => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/.test(m.name) && !/image|tts|audio|live|embedding|vision|robotics|computer/.test(m.name))
      .map(m => m.name.replace("models/", ""))
      .sort((a, b) => ver(b) - ver(a) || (/flash/.test(b) - /flash/.test(a)) || (/lite/.test(a) - /lite/.test(b)) || a.localeCompare(b));
  },

  async call(system, user, json = false) {
    const r = await fetch(`${API}/models/${this.model}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": this.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: json ? 0 : 0.3, ...(json ? { responseMimeType: "application/json" } : {}) } }),
    });
    if (!r.ok) throw new Error(`Gemini returned ${r.status}` + (r.status === 429 ? " (rate limit)" : r.status === 404 ? " (model not available; pick another in Settings)" : ""));
    const data = await r.json(), text = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
    if (!text) throw new Error("Gemini returned an empty answer");
    return text;
  },

  // question -> {intent, metric_id, compare}
  async plan(question, catalog) {
    const system = `You route questions about one bank's performance to a calculation engine. Reply with JSON only, in the form
{"intent": "explain" | "value" | "define" | "breakdown" | "limits" | "unknown", "metric_id": string or null, "compare": "qoq" | "yoy"}.
- explain: why a metric changed, what drives it, what is pushing it up or down.
- value: what the metric is now, or its trend.
- define: how a term is defined or calculated.
- breakdown: which products or segments account for it.
- limits: regulatory (RBI) limits, compliance, headroom, breaches. metric_id may be null.
- unknown: the question is not about this bank's metrics.
compare is "yoy" only if the question mentions a year, annual or year-on-year; otherwise "qoq".
metric_id must be one of the ids in this catalogue (id | name | other names):
${catalog}`;
    const out = JSON.parse(await this.call(system, question, true));
    return { intent: out.intent, metric: out.metric_id, compare: out.compare === "yoy" ? "yoy" : "qoq" };
  },

  async narrate(question, facts) {
    const system = `You are a bank performance analyst briefing a senior executive at an Indian bank.
Use only the FACTS given. Never state a number that is not in FACTS. Do not mention JSON, engines or tools.
Write 3 to 5 short sentences in plain English: the answer first, then the main drivers with their figures, then one thing to check next.
No headings, no bullet lists, no markdown except **bold** for at most three key figures.`;
    return this.call(system, `QUESTION: ${question}\n\nFACTS:\n${JSON.stringify(facts)}`);
  },
};
