# goodscan

Scan a food or cosmetic barcode and see if it is good for you. goodscan reads the open databases of
[Open Food Facts](https://world.openfoodfacts.org) and [Open Beauty Facts](https://world.openbeautyfacts.org)
and gives a 0–100 score you can check line by line, every point with its source: the Nutri-Score,
how processed it is, what EFSA, IARC and the EU's classifications say about each additive or
cosmetic ingredient, the studies behind them, and better choices in the same category. It works
for products from the US, France, Germany and the 150+ countries Open Food Facts covers, in
English, French and German. Set your preferences (allergens,
vegan, low salt…) and it tells you whether a product is for you, the way the Open Food Facts apps
do. Connect your own AI model if you like, to have a score explained, ask questions, or, when a
product is missing, read its label from a photo or look it up on the web. An installable PWA: no account, no server.

**→ [goodscan.maxgfr.fr](https://goodscan.maxgfr.fr/)**

<p align="center">
  <a href="https://goodscan.maxgfr.fr/"><img src="docs/demo.webp" width="380" alt="Demo: a jar's barcode is scanned with the phone's camera, the product gets a score of 0 with the reasons, then the better choices of its category, what its additive does, and the best of them, scored 99"></a><br>
  <sub>Product data and photos: Open Food Facts contributors (ODbL, CC BY-SA).</sub>
</p>

What you get, for any barcode or product name:
- **A 0–100 score you can check line by line**: where it starts (the Nutri-Score) and every
  point it gains or loses, each with its reason and source.
- **Every additive explained**: what it does (emulsifier, colour, sweetener…), how worrying it
  is on a six-step scale that never disagrees with the score, and why, in plain words: EFSA,
  IARC, the EU's lists, the cited studies, the US bans. On a tap, your own AI model explains
  it in full.
- **Allergens next to the verdict**, and whether the product fits your preferences (vegan, no
  gluten, low salt…).
- **Better choices** in the same category, for your market.
- **Cosmetics too**: an ingredient score from the EU Cosmetics Regulation, CMR, endocrine
  disruptors, PFAS and fragrance allergens.

## How it works

1. **Scan.** The back camera reads EAN-13, EAN-8, UPC-A and UPC-E codes with the browser's own
   `BarcodeDetector` where there is one (Chrome on Android and macOS), and with ZXing in
   WebAssembly everywhere else (iOS, Firefox, Windows), through the
   [`barcode-detector`](https://github.com/Sec-ant/barcode-detector) ponyfill. The `.wasm` is
   served from this site and cached for offline use. You can also type the digits or pick a
   photo.
2. **Look up.** The page asks the Open Food Facts API v3 directly (CORS is open, no key), in your
   language, then Open Beauty, Pet Food and Products Facts. A UPC-A is also tried as its EAN-13.
   It identifies itself with `X-User-Agent` and brakes itself under the API's 15 reads a minute.
   Products are kept a week in IndexedDB, so a second scan is instant and works offline; one read
   from a label photo stays for as long as no database knows it.

   **By name:** the same field takes a product name. The page asks the four databases' full-text
   search at once (`/cgi/search.pl?json=1`, CORS open) and interleaves their answers, food first,
   each marked with where it comes from (cosmetic, pet food, product); a tap opens it straight in
   its own database. Open Food Facts sheds load with a quick 503 about half the time, so it is
   asked again, twice at most, within the 10 searches a minute it allows; a database that still
   does not answer is named above the others' results, with a retry. (Search-a-licious only
   allows `localhost` in its CORS policy,
   [search-a-licious#427](https://github.com/openfoodfacts/search-a-licious/issues/427).)
3. **Score.** Deterministic and explained, in [`src/score/score.ts`](src/score/score.ts):
   - start from nutrition: the 2023 Nutri-Score mapped onto 0–100 (A ≈ 85–100 … E ≈ 0–23),
     the database's, or one goodscan computes from the nutrition facts when the database could
     not (Nutella in France, label photos); our computation matches Open Food Facts' own on
     every product that has one;
   - processing: −12 for ultra-processed (NOVA 4), −4 for processed (NOVA 3);
   - additives, each counted once for the strongest thing said about it: −25 for an additive the
     EU does not authorise, such as titanium dioxide or potassium bromate (the score cannot pass
     25); −15 for a high risk, from EFSA's overexposure or the official lists (IARC 1 or 2A, a CMR
     1A/1B, an EU-identified endocrine disruptor; the score cannot pass 49); −6 for a moderate one:
     science that weighs (see [Science](#science)), EFSA's moderate overexposure, IARC 2B, a
     suspected CMR or endocrine disruptor (see [Official lists](#official-lists-for-every-ingredient));
     −45 at most in all;
   - processed meat −10 and the score cannot pass 49 (IARC group 1: it causes colorectal
     cancer), red meat −5 (IARC group 2A), from IARC Monographs volume 114 ([Bouvard et al., The
     Lancet Oncology, 2015](https://doi.org/10.1016/S1470-2045(15)00444-1)); less than an additive
     because the Nutri-Score already counts their salt and fat. A stock or a sauce tagged with its
     meat is not meat;
   - organic +5, palm oil −3; water is 100, alcohol 20 at most;
   - 75 and up is excellent, 50 good, 25 poor, below that bad.
4. **Your market first.** With a US browser, the FDA-style box comes first: saturated fat, sodium
   and added sugars per serving, Low (≤ 5 % DV) / Med / High (≥ 20 % DV), as in the FDA's
   proposed front-of-package "Nutrition Info" box. Elsewhere the Nutri-Score, NOVA and Green-Score
   come first. You can switch in Settings.
5. **For you.** Open Food Facts computes, for every product, how it does on 28 attributes
   (Nutri-Score, low salt, no gluten, vegan, palm-oil free, organic…), titled in your language.
   goodscan matches them against your preferences the way the Open Food Facts website and apps do:
   important ×1, very important ×2, mandatory ×2 and it rules a product out when it fails.
6. **Ask AI (optional).** Connect a model through
   [llm-connect](https://github.com/maxgfr/llm-models/tree/main/packages/llm-connect) (OpenAI,
   Anthropic, Gemini, Mistral, OpenRouter, any provider in the
   [llm-models](https://github.com/maxgfr/llm-models) catalog, or a local server such as Ollama or
   LM Studio) to explain a score, explain one additive, answer a question about the product, or
   read the nutrition facts and ingredients from a photo. Label values go through the same
   score, marked "estimated by AI": the model never gives the score itself.

   **Web search.** With a model that has its provider's own web search (Claude, GPT, Gemini;
   llm-connect's `webSearchTools`), a barcode or a name no database knows can be looked up on the
   web, on a tap: the model searches (5 searches at most on Anthropic), a second call with no tool
   reads its report into the label's fields, and goodscan scores them, marked "estimated by AI from
   the web" with the pages it read. A barcode found that way is kept a week like a database answer.
   "Ask AI" has a "Search the web" mode too, for what the facts leave out (a recall, the maker's
   page), with its sources under the answer.

## Every additive, explained

Each additive of a food gets one level, from the same rule as the score
([`additiveLevel`](src/score/score.ts)), so the label can never say "no known risk" while the
score takes points off; a test checks it on all 726 additives of the taxonomy:

| Level                 | What it means                                                                                                                                  | Points                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Not allowed in the EU | on no EU list, or removed from it (titanium dioxide, potassium bromate…)                                                                       | −25, score at most 25 |
| High concern          | EFSA's high overexposure risk, IARC 1 or 2A, a CMR 1A/1B, an EU-identified endocrine disruptor                                                 | −15, score at most 49 |
| Moderate concern      | an official position of concern or two human studies that agree, EFSA's moderate overexposure, IARC 2B, a suspected CMR or endocrine disruptor | −6                    |
| Low concern           | something said that does not weigh: a lone animal or lab study, an ANSES watch, a US ban                                                       | shown, not counted    |
| No concern found      | EFSA judged intakes safe or re-evaluated it, and nothing above applies                                                                         | none                  |
| Nothing flagged       | none of these sources says anything; not proof that it is safe                                                                                 | none                  |

The additives are listed worst first. Each row shows what the additive is used for (Open Food
Facts' classes: emulsifier, colour, sweetener, or its E-number family when no class says),
its level, and the strongest reason in one line. Open it for:
- what that class of additive does, in the EU's words;
- every reason behind the level, strongest first: EFSA, the official lists, the cited studies
  (counted as concerns or reassuring), the US bans, ANSES's watch, EFSA's re-evaluation with its
  link;
- [what science says](#science), finding by finding;
- **Explain with AI**, with your own model: what the additive is and why it is in this product,
  what the evidence says and who should be careful, from the same facts. The model is told the
  level and why, and explains it without rating it again; the "Search the web" switch of Ask AI
  applies, and an answer is kept for the session.

## Science

Under each additive, a "What science says" panel lists what is known about it, finding by
finding: an official position (WHO, IARC, JECFA, EFSA, FDA, ANSES) or a study in people (cohort,
trial, meta-analysis), in animals or in the lab, each marked as a concern or reassuring, with its
source, its year and a link to its DOI or PubMed record. Sweeteners (aspartame, acesulfame K,
sucralose, erythritol…), emulsifiers (carrageenan, carboxymethylcellulose, mono- and diglycerides,
polysorbate 80), the Southampton azo colours, titanium dioxide, erythrosine, nitrites and nitrates
and a few more are covered, in [`src/data/evidence.ts`](src/data/evidence.ts).

The findings come from a deep, verified literature research with
[ultrasearch](https://github.com/maxgfr/ultrasearch) in
[docs/research/additives-evidence](docs/research/additives-evidence/README.md): every claim cites a
fetched source, was checked against it by an adversarial pass, and every DOI and PMID was
resolved on Crossref and PubMed. Only claims that passed are in the app.

The score counts a finding only when it is weighty: an official position of concern, or at least
two human studies that agree. Then the additive costs 6 points, in food as in drinks (the
Nutri-Score only counts sweeteners in drinks). A single study, or animal and lab work, is shown
but costs nothing. An additive EFSA already rates at a high risk of overexposure, or that the EU
does not authorise, keeps that stronger penalty alone.

### US food laws

Each additive also shows the US rules that name it, from a verified research with ultrasearch in
[docs/research/us-food-laws](docs/research/us-food-laws/README.md) (101 sources, every claim
checked against its source, primary texts first: the Federal Register, the FDA, state codes):
the FDA's revocations (brominated vegetable oil in 2024, Red No. 3 from 2027), statewide bans
(California's Food Safety Act from 2027, Arkansas and West Virginia from 2028), warning labels
(Texas, Louisiana), the FDA's non-binding plan to phase out petroleum-based dyes, and the
school-meal bans of thirteen states, shown as one line. Laws that are signed but stayed in court
(West Virginia's, Texas's) say so. They are shown, not counted: for food, the EU's list of
authorised additives is the reference, and every additive a US rule names is either authorised
there with its conditions or already penalised as not authorised; the FDA's own positions that
weigh are in the cited evidence.

## Cosmetics

A barcode Open Food Facts does not know is looked up in Open Beauty Facts too, and a cosmetic gets
an **ingredient score** out of 100, with the same verdicts as food. Open Beauty Facts gives the
ingredient list (INCI) but no hazard data, so goodscan keeps its own list of ingredients of concern,
each with its rule or finding and its sources, in [`src/data/cosmetics.ts`](src/data/cosmetics.ts):
- banned in EU cosmetics (Regulation (EC) No 1223/2009, annex II), −40, and the score cannot pass
  20;
- carcinogenic, mutagenic or toxic for reproduction (CMR), or an endocrine disruptor identified in
  the EU, −25, at most 49;
- a PFAS, −20, at most 49; a ban in a US state (California's AB 2762 and others), in Canada or
  by the FDA that no EU rule covers, −20;
- restricted in EU cosmetics (annex III, or a REACH restriction such as the cyclic silicones D4,
  D5 and D6), or a suspected CMR or endocrine disruptor, −8;
- a fragrance allergen of the EU labelling list (Regulation (EU) 2023/1545) or a sensitiser, −3
  each, −15 at most.

Each ingredient counts once, at its strongest category. The list is matched after removing case,
accents and punctuation, alternative names in parentheses or after a slash ("Aqua/Water/Eau",
"Parfum (Fragrance)"), and colour codes such as `CI 77891`, against INCI names and their French
and German synonyms, and against Open Beauty Facts' own ingredient tags. Only whole names match:
"sans parfum" is not a fragrance. With no list, there is no score until a photo of the pack is
read by your model, and that list goes through the same score.

The list comes from a deep, verified web research with
[ultrasearch](https://github.com/maxgfr/ultrasearch) in
[docs/research/cosmetics](docs/research/cosmetics/README.md), on the regulations' texts, SCCS
opinions, ECHA and edlists.org.

## Official lists, for every ingredient

Beyond the cited findings and the hand-kept cosmetic list, every food additive and every cosmetic
ingredient is checked against official lists, joined by CAS number, by `bun run hazards` (it
rebuilds [`src/data/hazards.json`](src/data/hazards.json) from the sources, like `bun run
additives`):
- IARC Monographs classifications: groups 1 and 2A are a high risk, 2B a moderate one.
  Classifications tied to a context that does not apply (ethanol _in alcoholic beverages_,
  occupational dust, a drug regimen) are left out.
- The EU harmonised classification (CLP, Annex VI of Regulation (EC) No 1272/2008), as relayed by
  PubChem under CC BY 4.0: carcinogenic, mutagenic or toxic for reproduction in category 1A/1B is
  a high risk, category 2 a moderate one, skin and respiratory sensitisers a low one. Only a
  compound's own CAS number counts, so a polymer does not inherit its monomer's classification.
- The EU endocrine-disruptor lists ([edlists.org](https://edlists.org)): list I (identified by the
  EU) is a high risk, list III (identified by a national authority) a moderate one, list II (under
  investigation) is shown and costs nothing.
- For cosmetics, the annexes of the Cosmetics Regulation for all 22,000 INCI ingredients of the
  Open Beauty Facts taxonomy (CosIng data), shown on each ingredient with a link to its CosIng
  record. An annex II reference is not counted as a ban: several entries only ban an impure grade
  or some uses (petrolatum, unless fully refined). Outright bans come from the hand-kept list.
- For cosmetics too, the ingredients prohibited in Canada
  ([Health Canada's Cosmetic Ingredient Hotlist](https://www.canada.ca/en/health-canada/services/consumer-product-safety/cosmetics/cosmetic-ingredient-hotlist-prohibited-restricted-ingredients/hotlist.html),
  its prohibited table: the restricted one is mostly concentrations, labels and impurities, and
  would flag glycerin) and the FDA's prohibited and restricted cosmetic ingredients (21 CFR 700,
  250.250). Like a US state ban, they count (−20) only where no EU rule covers the ingredient:
  eyelash serums' prostaglandin analogues, prohibited in Canada and named by no EU text, are
  flagged; a thioglycolate the EU allows within limits is not.
- Not included: California's Proposition 65 list, which OEHHA serves behind an anti-bot wall and
  no open mirror carries.
- Additives get their CAS numbers from Wikidata, through the Open Food Facts taxonomy.

`src/data/hazards.json` is derived from the Open Food Facts and Open Beauty Facts taxonomies, so it
is shared under the ODbL like them; the CLP data is © European Union, CC BY 4.0.

Each additive counts once, for the strongest thing said about it (see
[Every additive, explained](#every-additive-explained)). Each cosmetic ingredient of the list
shows its level in the same words (high, moderate or low concern, or on none of the lists), with
its explanation and sources a tap away.

## Better choices

When a product is not excellent, goodscan suggests up to four products of the same category that
score better, as Yuka does, with their photo and score; a tap opens them. Open Food Facts' search
cannot carry this from a page (it sheds load with a 503 most of the time), so `bun run
alternatives` reads the whole Open Food Facts and Open Beauty Facts exports in one stream (about
1.5 GB, half a minute), scores every product with goodscan's own score and keeps, for each
taxonomy category and market (France, Germany, the US, the world), the eight best scoring 50 or
more. The site serves them as 256 static files, a category's file picked by a hash of its tag;
the deploy workflow rebuilds them on every release and every Monday, and the app fetches only the
file it needs.

To keep suggestions honest:
- only products people scan, with their grade, their ingredients and their NOVA group, and whose
  ingredient list was mostly recognised (a list read in a language the parser knows poorly misses
  its additives);
- the same product under another barcode is never suggested for itself;
- the product's own most specific category first, the world market before a broader category,
  never a root category, and never a category with fewer than three good products, where misfiled
  products would lead.

Suggestions only follow the database: a product filed in the wrong category gets that category's
suggestions.

## Sources

The data choices were checked with a cited, verified web research (116 sources) in
[docs/research](docs/research/README.md), and against the live APIs by `bun run e2e-live`, which
also checks that every official source the scripts read still answers in the shape they expect.
- Products, additives taxonomy, preference attributes: Open Food Facts and its sister databases,
  [ODbL](https://opendatacommons.org/licenses/odbl/1-0/); images CC BY-SA. Each product page links
  back to its Open Food Facts page. `bun run additives` and `bun run attributes` refresh the
  extracts in `src/data/` from the live taxonomy.
- Additive risks: EFSA re-evaluations, as recorded by Open Food Facts
  (`efsa_evaluation_overexposure_risk`, and the evaluation's DOI and date), plus a short
  hand-kept list of additives the EU does not authorise ([`src/data/eu.ts`](src/data/eu.ts)).
- What an additive does: the classes of the Open Food Facts additives taxonomy, and each class's
  description from the `additives_classes` taxonomy, in English, French and German
  ([`src/data/additiveClasses.json`](src/data/additiveClasses.json), `bun run additives`).
- Official lists, for every additive and cosmetic ingredient (`bun run hazards`, see
  [Official lists](#official-lists-for-every-ingredient)): IARC Monographs; the EU harmonised
  classification (CLP Annex VI) through PubChem, © European Union, CC BY 4.0; the EU
  endocrine-disruptor lists (edlists.org); CosIng annexes through the Open Beauty Facts taxonomy;
  Health Canada's Cosmetic Ingredient Hotlist; the FDA's prohibited and restricted cosmetic
  ingredients; CAS numbers of additives from Wikidata (CC0).
- US food laws: federal and state rules on additives, verified in
  [docs/research/us-food-laws](docs/research/us-food-laws/README.md).
- Processed and red meat: IARC Monographs volume 114 ([Bouvard et al., 2015](https://doi.org/10.1016/S1470-2045(15)00444-1)).
- Better choices: the full Open Food Facts and Open Beauty Facts exports (ODbL), ranked with
  goodscan's own score (`bun run alternatives`).
- What science says: official positions and human studies, cited with their DOI or PMID
  ([docs/research/additives-evidence](docs/research/additives-evidence/README.md)).
- Cosmetic ingredients: EU Cosmetics Regulation annexes, fragrance allergens of Regulation (EU)
  2023/1545, SCCS opinions, ECHA, the EU endocrine-disruptor lists, California AB 2762
  ([docs/research/cosmetics](docs/research/cosmetics/README.md)). Cosmetics data: Open Beauty Facts,
  ODbL.
- Nutri-Score 2023 tables: the Nutri-Score Scientific Committee's updated algorithm (in force in
  Germany and France since 2024–2025).
- US box: FDA Daily Values (saturated fat 20 g, sodium 2300 mg, added sugars 50 g).

goodscan is a guide, not medical advice; data can be wrong or out of date.

## Privacy

- History, cached products and preferences stay in your browser (IndexedDB, localStorage). One
  button erases them, with the AI model and its key.
- goodscan has an address of its own, so no other site shares its browser storage. Every project
  page of its old address, maxgfr.github.io, shares one: [this page](https://goodscan.maxgfr.fr/move.html)
  copies the data left there. Everything goodscan keeps is named after it, and when the storage is
  full, the settings say a change is kept for this page only instead of "Saved".
- The page talks to Open Food Facts and, if you connect one, to your AI provider, straight from
  your browser. The API key is encrypted at rest with PQBox under a device key in IndexedDB.
- A strict Content Security Policy: scripts only from this site, images only from this site and
  the Open *Facts image servers.

## Develop

```bash
bun install
bun run dev        # http://localhost:5173
bun run test       # unit tests (score, Nutri-Score, matching, API client, i18n, AI)
bun run test:e2e   # build + Playwright, incl. a real camera scan from a fake video
bun run e2e-live   # against the four real Open Facts databases and every official source (by hand)
bun run alternatives # the better-choice lists in public/alternatives (not committed)
bun run typecheck && bun run lint
```

A deployment can offer a model without visitors' keys by building with `VITE_LLM_ENDPOINT` (an
OpenAI-compatible proxy holding the key) and `VITE_LLM_MODEL`.

Stack: Bun, Vite, React, Tailwind, vite-plugin-pwa, barcode-detector (ZXing WebAssembly),
llm-connect and llm-models, AI SDK, zod, Playwright. MIT license.
