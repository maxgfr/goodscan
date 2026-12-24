import { describe, expect, test } from "bun:test";
import { MockLanguageModelV4 } from "ai/test";
import { type LlmSettings, resolveCapabilities } from "llm-connect";
import { RAW } from "../data/fixtures";
import { normalize } from "../data/off";
import { DEFAULT_PREFERENCES, matchProduct } from "../score/match";
import { scoreProduct } from "../score/score";
import { fopBox } from "../score/us";
import { AiError } from "./call";
import {
  additiveFacts,
  explainAdditive,
  explainProduct,
  findOnline,
  type LabelAnswer,
  type OnlineAnswer,
  productFacts,
  productFromCosmeticLabel,
  productFromLabel,
  productFromOnline,
  readLabel,
  WEB_SEARCH_RULE,
} from "./product";
import { proxySettings } from "./settings";

const settings: LlmSettings = {
  apiKey: "sk-test-123456",
  model: "gpt-test",
  providerId: "openai",
  providerNpm: "@ai-sdk/openai",
};

function answering(text: string) {
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (opts) => {
      prompts.push(opts.prompt);
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 10, text: 10, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}

const caps = (vision: boolean, webSearch = false) =>
  resolveCapabilities({
    kind: "openai",
    modelId: "gpt-test",
    override: { vision, webSearch: webSearch ? "openai:web_search" : null },
  });

/** A model answering each call in turn, the first with the pages it read. */
function researching(answers: string[], urls: string[] = []) {
  const calls: { prompt: unknown; tools: string[] }[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (opts) => {
      const n = calls.length;
      calls.push({ prompt: opts.prompt, tools: (opts.tools ?? []).map((t) => t.name) });
      return {
        content: [
          ...(n === 0
            ? urls.map((url, i) => ({
                type: "source" as const,
                sourceType: "url" as const,
                id: String(i),
                url,
                title: `Page ${i}`,
              }))
            : []),
          { type: "text" as const, text: answers[n] ?? "" },
        ],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 10, text: 10, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
  return { model, calls };
}

const label: LabelAnswer = {
  name: "Granola maison",
  brands: "Test",
  isBeverage: false,
  per100: {
    energyKcal: 450,
    fat: 18,
    saturatedFat: 3,
    sugars: 22,
    addedSugars: null,
    salt: 0.3,
    fiber: 7,
    proteins: 9,
    fruitsVeg: null,
  },
  servingGrams: 40,
  ingredients: "avoine, sucre, huile de tournesol, noisettes, E322",
  additives: ["E322"],
  allergens: ["gluten", "nuts"],
  nova: 3,
  organic: true,
  confidence: "high",
};

describe("AI", () => {
  test("explains from the facts, in the user's language", async () => {
    const p = normalize(RAW.nutellaDe, "off", "de");
    const score = scoreProduct(p);
    const facts = productFacts(p, score, matchProduct(p, DEFAULT_PREFERENCES));
    const { model, prompts } = answering("- Viel Zucker\n- Hochverarbeitet");
    const out = await explainProduct(
      { settings, model, capabilities: caps(false) },
      facts,
      "de",
      "Für Kinder?",
    );
    expect(out.text).toBe("- Viel Zucker\n- Hochverarbeitet");
    expect(out.sources).toEqual([]);
    const prompt = JSON.stringify(prompts[0]);
    expect(prompt).toContain("German");
    expect(prompt).toContain("Für Kinder?");
    expect(prompt).toContain("goodscanScore");
    expect(prompt).not.toContain("sk-test");
  });

  test("explains one additive from its level and its cited findings, never re-rating it", async () => {
    const p = normalize(RAW.cokeZero, "off", "en");
    const aspartame = scoreProduct(p).additives.find((a) => a.tag === "en:e951");
    if (!aspartame) throw new Error("no aspartame");
    const facts = additiveFacts(aspartame, p);
    expect(JSON.parse(facts).additive).toMatchObject({
      code: "E951",
      usedAs: ["sweetener"],
      goodscanLevel: "moderate",
    });
    const { model, calls } = researching(["- A sweetener\n- IARC 2B"]);
    const out = await explainAdditive(
      { settings, model, capabilities: caps(false, true) },
      facts,
      "fr",
    );
    expect(out.text).toBe("- A sweetener\n- IARC 2B");
    const prompt = JSON.stringify(calls[0]?.prompt);
    expect(prompt).toContain("French");
    expect(prompt).toContain("goodscanLevel is fixed");
    expect(prompt).toContain("IARC");
    expect(prompt).not.toContain(WEB_SEARCH_RULE);
    expect(calls[0]?.tools).toEqual([]);
    // With the search mode: the rule and the tool.
    const web = researching(["ok"]);
    await explainAdditive(
      { settings, model: web.model, capabilities: caps(false, true) },
      facts,
      "en",
      true,
    );
    expect(JSON.stringify(web.calls[0]?.prompt)).toContain(WEB_SEARCH_RULE);
    expect(web.calls[0]?.tools).toEqual(["web_search"]);
  });

  test("the product's facts carry each additive's level and official lists", () => {
    const p = normalize(RAW.cokeZero, "off", "en");
    const facts = JSON.parse(productFacts(p, scoreProduct(p), null));
    const aspartame = facts.additives.find((a: { code: string }) => a.code === "E951");
    expect(aspartame.goodscanLevel).toBe("moderate");
    expect(aspartame.officialLists.join(" ")).toContain("IARC");
  });

  test("reads a label and the same score applies", async () => {
    const { model } = answering(JSON.stringify(label));
    const image = { data: new Uint8Array([1, 2, 3]), mediaType: "image/jpeg" };
    const answer = await readLabel({ settings, model, capabilities: caps(true) }, image, "fr");
    const p = productFromLabel(answer, "1234567890128");
    expect(p).toMatchObject({
      source: "label",
      estimated: true,
      additives: ["en:e322"],
      nova: 3,
      servingGrams: 40,
    });
    expect(p.allergens).toEqual(["en:gluten", "en:nuts"]);
    const s = scoreProduct(p);
    expect(s.nutri?.computed).toBe(true);
    expect(s.value).not.toBeNull();
    expect(s.reasons.map((r) => r.key)).toContain("organic");
  });

  test("a photo needs a vision model", async () => {
    const { model } = answering("{}");
    const image = { data: new Uint8Array([1]), mediaType: "image/jpeg" };
    await expect(
      readLabel({ settings, model, capabilities: caps(false) }, image, "en"),
    ).rejects.toBeInstanceOf(AiError);
  });

  test("a label fills in what the database lacks, database values win", () => {
    const base = normalize(
      { code: "1", product_name: "X", nutriments: { sugars_100g: 10 } },
      "off",
      "en",
    );
    const p = productFromLabel(label, "1", base);
    expect(p.name).toBe("X");
    expect(p.source).toBe("off");
    expect(p.nutriments.sugars).toBe(10);
    expect(p.nutriments.salt).toBe(0.3);
  });

  test("the serving read on the label is the one the US box rates, unless the database has one", () => {
    const raw = { code: "1", product_name: "X", nutriments: { "added-sugars_100g": 12 } };
    const read = { ...label, servingGrams: 20 };
    const p = productFromLabel(read, "1", normalize(raw, "off", "en"));
    const box = fopBox(p);
    expect(box).toMatchObject({ per: "serving", grams: 20 });
    expect(box?.chips.find((c) => c.nutrient === "addedSugars")).toMatchObject({
      dv: 5,
      level: "low",
    });
    const known = normalize({ ...raw, serving_quantity: 30 }, "off", "en");
    expect(productFromLabel(read, "1", known).servingGrams).toBe(30);
  });

  test("the additives read on the label join the database's, and count", () => {
    const raw = { code: "1", product_name: "X", additives_tags: ["en:e330"] };
    const read = { ...label, additives: ["e330", "E 171"] };
    const p = productFromLabel(read, "1", normalize(raw, "off", "en"));
    expect(p.additives).toEqual(["en:e330", "en:e171"]);
    const s = scoreProduct(p);
    expect(s.reasons).toContainEqual({
      key: "additiveEu",
      additive: "en:e171",
      delta: -25,
      cap: 25,
    });
    expect(s.value).toBeLessThanOrEqual(25);
  });

  test("the allergens read on the label are never dropped", () => {
    const raw = { code: "1", product_name: "X", allergens_tags: ["en:milk", "en:nuts"] };
    const p = productFromLabel(label, "1", normalize(raw, "off", "en"));
    expect(p.allergens).toEqual(["en:milk", "en:nuts", "en:gluten"]);
  });

  test("an allergen read under another of its names is the one the preferences know", () => {
    const base = normalize({ code: "1", product_name: "X" }, "off", "en");
    const read = (...allergens: string[]) =>
      productFromLabel({ ...label, allergens }, "1", base).allergens;
    expect(read("en:gluten")).toEqual(["en:gluten"]);
    expect(read("Wheat", "barley", "gluten")).toEqual(["en:gluten"]);
    expect(read("soy", "sesame", "egg", "peanut", "almonds", "sulfites")).toEqual([
      "en:soybeans",
      "en:sesame-seeds",
      "en:eggs",
      "en:peanuts",
      "en:nuts",
      "en:sulphur-dioxide-and-sulphites",
    ]);
    // One the preferences do not have keeps its name.
    expect(read("Kiwi")).toEqual(["en:kiwi"]);
    const p = productFromLabel({ ...label, allergens: ["wheat"] }, "1", base);
    expect(matchProduct(p, { allergens_no_gluten: "mandatory" }).status).toBe("does_not_match");
  });

  test("a drink's label is scored as a drink when the database has no category", () => {
    const drink: LabelAnswer = {
      ...label,
      isBeverage: true,
      organic: false,
      nova: null,
      additives: [],
      per100: { ...label.per100, energyKcal: 42, sugars: 10.6, saturatedFat: 0, salt: 0 },
    };
    const known = (raw: object) =>
      productFromLabel(drink, "1", normalize({ code: "1", ...raw }, "off", "en"));
    const alone = scoreProduct(productFromLabel(drink, "1"));
    expect(scoreProduct(known({ product_name: "X" })).value).toBe(alone.value);
    // The database's own categories still decide.
    expect(known({ categories_tags: ["en:cereals"] }).isBeverage).toBe(false);
  });

  test("search mode: the provider's web search goes with the question, its pages come back", async () => {
    const p = normalize(RAW.nutellaFr, "off", "fr");
    const facts = productFacts(p, scoreProduct(p), null);
    const { model, calls } = researching(
      ["Rappel en 2026 (source : web)."],
      ["https://example.org/rappel", "https://example.org/rappel", "ftp://nope"],
    );
    const out = await explainProduct(
      { settings, model, capabilities: caps(false, true) },
      facts,
      "fr",
      "Des rappels ?",
      false,
      true,
    );
    expect(calls[0]?.tools).toEqual(["web_search"]);
    expect(JSON.stringify(calls[0]?.prompt)).toContain(WEB_SEARCH_RULE);
    expect(out.sources).toEqual([{ url: "https://example.org/rappel", title: "Page 0" }]);
    // Without the mode, no tool.
    const plain = researching(["ok"]);
    await explainProduct(
      { settings, model: plain.model, capabilities: caps(false, true) },
      facts,
      "fr",
    );
    expect(plain.calls[0]?.tools).toEqual([]);
  });

  test("search mode needs a model that searches the web", async () => {
    const { model, calls } = researching(["x"]);
    await expect(
      findOnline({ settings, model, capabilities: caps(false) }, { code: "1234567890128" }, "en"),
    ).rejects.toBeInstanceOf(AiError);
    expect(calls).toHaveLength(0);
  });

  test("a product found on the web: researched, then read, then scored like a label", async () => {
    const found: OnlineAnswer = {
      ...label,
      found: true,
      kind: "food",
      code: "1234567890128",
      ingredients: label.ingredients,
    };
    const { model, calls } = researching(
      [
        "Granola maison, Test. Per 100 g: 450 kcal… Sources: https://shop.example/granola",
        JSON.stringify(found),
      ],
      ["https://shop.example/granola"],
    );
    const result = await findOnline(
      { settings, model, capabilities: caps(false, true) },
      { code: "1234567890128" },
      "fr",
    );
    expect(calls.map((c) => c.tools)).toEqual([["web_search"], []]);
    expect(JSON.stringify(calls[0]?.prompt)).toContain("barcode 1234567890128");
    expect(JSON.stringify(calls[1]?.prompt)).toContain("Per 100 g: 450 kcal");
    const p = productFromOnline(result, "1234567890128");
    expect(p).toMatchObject({ source: "label", estimated: true, code: "1234567890128" });
    expect(p?.webSources).toEqual([{ url: "https://shop.example/granola", title: "Page 0" }]);
    expect(p && scoreProduct(p).value).not.toBeNull();

    // By name: the barcode the pages gave becomes the product's.
    expect(productFromOnline(result, "")?.code).toBe("1234567890128");
    // Nothing usable: no product.
    expect(productFromOnline({ answer: { ...found, found: false }, sources: [] }, "1")).toBeNull();
    expect(productFromOnline({ answer: { ...found, kind: "other" }, sources: [] }, "1")).toBeNull();
    const empty = {
      ...found,
      ingredients: null,
      per100: Object.fromEntries(Object.keys(found.per100).map((k) => [k, null])),
    } as OnlineAnswer;
    expect(productFromOnline({ answer: empty, sources: [] }, "1")).toBeNull();
  });

  test("a cosmetic found on the web is scored from its ingredient list", () => {
    const cosmetic: OnlineAnswer = {
      ...label,
      found: true,
      kind: "cosmetic",
      code: null,
      name: "Crème test",
      ingredients: "Aqua, Glycerin, Parfum, Limonene, Linalool, Butylphenyl Methylpropional",
    };
    const p = productFromOnline({ answer: cosmetic, sources: [] }, "3600000000009");
    expect(p).toMatchObject({ source: "obf", estimated: true, name: "Crème test" });
    expect(p?.webSources).toBeUndefined();
    const s = p ? scoreProduct(p) : null;
    expect(s?.value).not.toBeNull();
    expect(s?.cosmetic?.length).toBeGreaterThan(0);
  });

  test("a photo that shows no ingredient list makes no reading", () => {
    const base = normalize({ code: "1", product_name: "X" }, "obf", "en");
    const read = (ingredients: string) =>
      productFromCosmeticLabel({ name: null, ingredients, confidence: "low" }, base);
    expect(read(" ")).toBeNull();
    expect(read("Ingredients:")).toBeNull();
    expect(read("Aqua, Glycerin")).toMatchObject({
      estimated: true,
      ingredients: "Aqua, Glycerin",
    });
  });

  test("a site proxy, only with a valid endpoint", () => {
    expect(proxySettings(undefined, undefined)).toBeNull();
    expect(proxySettings("not a url", "m")).toBeNull();
    expect(proxySettings("https://proxy.example/v1", "small")).toMatchObject({
      apiKey: "",
      customEndpoint: "https://proxy.example/v1",
      customModel: "small",
    });
  });
});
