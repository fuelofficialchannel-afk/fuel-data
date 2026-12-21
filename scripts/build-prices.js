// Scarica i due file ufficiali del MIMIT (prezzi carburanti Italia), li unisce e li spezza in "tessere" geografiche
// da 0,5° (docs/prices/t_<ix>_<jx>.json). L'app scarica solo le tessere intorno a te. Nessuna dipendenza: Node 18+.
// Uso: node scripts/build-prices.js [cartella-output]     (ANAGRAFICA_URL / PREZZI_URL per test con file finti)
const fs = require("fs"), path = require("path");
const ANAGRAFICA_URL = process.env.ANAGRAFICA_URL || "https://www.mimit.gov.it/images/exportCSV/anagrafica_impianti_attivi.csv";
const PREZZI_URL = process.env.PREZZI_URL || "https://www.mimit.gov.it/images/exportCSV/prezzo_alle_8.csv";
const OUT = path.resolve(process.argv[2] || "docs/prices");
const TILE = 0.5;
const FUEL_KEYS = {
  "Benzina": "benzina", "Gasolio": "gasolio", "GPL": "gpl", "Metano": "metano",
  "Blue Super": "benzina_s", "Benzina Plus": "benzina_s", "Hi-Q Perform+": "benzina_s", "Benzina Speciale": "benzina_s", "Supreme Unleaded": "benzina_s",
  "Blue Diesel": "gasolio_s", "Gasolio Premium": "gasolio_s", "Gasolio Speciale": "gasolio_s", "Diesel Plus": "gasolio_s", "Hi-Q Diesel": "gasolio_s", "Excellium Diesel": "gasolio_s", "Supreme Diesel": "gasolio_s",
  "GNL": "gnl", "L-GNC": "metano", "AdBlue": "adblue", "HVO": "hvo", "HVOlution": "hvo", "HVO Diesel": "hvo"
};
function parseCsv(raw) {
  const lines = raw.split("\n").map(l => l.trim()).filter(Boolean);
  const h = lines.findIndex(l => l.toLowerCase().startsWith("idimpianto"));
  if (h < 0) throw new Error("intestazione CSV non trovata");
  const head = lines[h].split("|");
  return lines.slice(h + 1).map(line => { const c = line.split("|"), o = {}; head.forEach((k, i) => { o[k] = c[i]; }); return o; });
}
const dt = s => { if (!s) return 0; const [d, t] = s.split(" "); const [dd, mm, yy] = d.split("/"); return new Date(`${yy}-${mm}-${dd}T${t || "00:00:00"}`).getTime(); };
async function get(u) { const r = await fetch(u, { headers: { "User-Agent": "FuelApp-data/1.0" } }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.text(); }
(async () => {
  const [a, p] = await Promise.all([get(ANAGRAFICA_URL), get(PREZZI_URL)]);
  const imp = new Map();
  for (const r of parseCsv(a)) {
    const lat = parseFloat(r["Latitudine"]), lng = parseFloat(r["Longitudine"]);
    if (!r["idImpianto"] || isNaN(lat) || isNaN(lng) || lat < 35 || lat > 48 || lng < 6 || lng > 19) continue; // solo Italia
    imp.set(r["idImpianto"], { id: r["idImpianto"], gestore: r["Gestore"] || "", bandiera: r["Bandiera"] || "", nome: r["Nome Impianto"] || "", indirizzo: r["Indirizzo"] || "", comune: r["Comune"] || "", provincia: r["Provincia"] || "", lat: +lat.toFixed(5), lng: +lng.toFixed(5), prezzi: {} });
  }
  for (const r of parseCsv(p)) {
    const s = imp.get(r["idImpianto"]); if (!s) continue;
    const key = FUEL_KEYS[r["descCarburante"]]; if (!key) continue;
    const prezzo = parseFloat(r["prezzo"]); if (isNaN(prezzo) || prezzo <= 0 || prezzo === 1) continue;
    const slot = s.prezzi[key] || (s.prezzi[key] = {}), side = r["isSelf"] === "1" ? "self" : "servito", cur = slot[side];
    if (!cur || dt(r["dtComu"]) > dt(cur.dtComu)) slot[side] = { prezzo, dtComu: r["dtComu"] };
  }
  const tiles = new Map(); let n = 0;
  for (const s of imp.values()) {
    if (!Object.keys(s.prezzi).length) continue; n++;
    const k = Math.floor((s.lat + 90) / TILE) + "_" + Math.floor((s.lng + 180) / TILE);
    (tiles.get(k) || tiles.set(k, []).get(k)).push(s);
  }
  if (n < (+process.env.MIN_STATIONS || 5)) throw new Error("troppo pochi impianti (" + n + "): non pubblico");   // protegge da file vuoti/rotti
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  for (const [k, v] of tiles) fs.writeFileSync(path.join(OUT, `t_${k}.json`), JSON.stringify(v));
  fs.writeFileSync(path.join(OUT, "meta.json"), JSON.stringify({ updatedAt: new Date().toISOString(), tile: TILE, stazioni: n, tessere: tiles.size }));
  console.log(`OK: ${n} impianti in ${tiles.size} tessere -> ${OUT}`);
})().catch(e => { console.error("ERRORE:", e.message); process.exit(1); });
