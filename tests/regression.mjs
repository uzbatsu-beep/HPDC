// Регрессионная проверка HPDC.html (пакет P7, развитие QA-чеклиста §7 DEVELOPMENT_PLAN.md).
// Запуск из корня проекта:  node tests/regression.mjs
// Проверяет: синтаксис основного скрипта; целостность данных (PARTS/CONTROL/DEFECTS/
// GLOSSARY+EN/DOE/FIGS/WIDGETS, xref-якоря); независимый пересчёт числовых примеров
// и дефолтов виджетов. Браузерный DOM-смоук (§7 п.2,5) этим скриптом не заменяется.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../HPDC.html', import.meta.url), 'utf8');
let passes = 0, fails = 0;
const ok = (cond, name, extra = '') => {
  if (cond) { passes++; console.log('  ok  ' + name); }
  else { fails++; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
};
const near = (name, a, b, tol) => ok(Math.abs(a - b) <= tol, `${name} (${a} ≈ ${b})`);

// --- 1. Синтаксис основного скрипта ---
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const main = scripts[scripts.length - 1];
try { new vm.Script(main); ok(true, 'синтаксис основного скрипта'); }
catch (e) { ok(false, 'синтаксис основного скрипта', e.message.split('\n')[0]); }

// --- 2. Данные в песочнице (хелперы → PARTS → CONTROL → DEFECTS…CHECKLIST) ---
const ctx = {};
vm.createContext(ctx);
const slice = (a, b) => {
  const i = main.indexOf(a), j = main.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('marker not found: ' + a);
  return main.slice(i, j);
};
try {
  const code = [
    slice('const P=', '/* ---------- svg helpers'),
    slice('const PARTS=', 'const CONTROL='),
    slice('const CONTROL=', 'const DEFECTS='),
    slice('const DEFECTS=', 'const WS='),
    ';globalThis.__data={PARTS,CONTROL,DEFECTS,DGROUPS,GLOSSARY,GLOSSARY_EN,DOE,SCENARIOS};'
  ].join('\n');
  vm.runInContext(code, ctx);
  ok(true, 'извлечение и выполнение блоков данных');
} catch (e) { ok(false, 'извлечение блоков данных', e.message.split('\n')[0]); }
const { PARTS, CONTROL, DEFECTS, DGROUPS, GLOSSARY, GLOSSARY_EN, DOE, SCENARIOS } = ctx.__data || {};
if (!PARTS) { console.log(`\nИтого: ${passes} ok, ${fails} FAIL`); process.exit(1); }

// --- 3. Структура ---
ok(PARTS.map(p => p.id).join(',') === '1,2,3,4', 'четыре части в порядке');
const mods = PARTS.flatMap(p => p.modules.map(m => ({ part: p.id, id: m.id })));
const mm = mods.map(m => m.id).filter(id => /^m\d+$/.test(id));
ok(mm.length === 28 && mm[0] === 'm0' && mm[27] === 'm27', `модули m0–m27 (${mm.length})`);
ok(mods.filter(m => /^ref-/.test(m.id)).length === 4, 'справочные разделы R1–R4 на месте');
ok(mm.every(id => CONTROL[id]), 'CONTROL покрывает все модули m0–m27');

// блоки: виджеты и рисунки
const wids = new Set(), figRefs = new Set(), figOrder = [];
PARTS.forEach(p => {
  const blocks = [...p.modules.flatMap(m => m.blocks)];
  blocks.forEach(b => { if (b.t === 'w') wids.add(b.id); if (b.t === 'fig') { figRefs.add(b.n); figOrder.push(b.n); } });
});
const wspan = main.slice(main.indexOf('const WIDGETS={'), main.indexOf('/* ---------- render'));
const wkeys = [...wspan.matchAll(/^(\w+)\(root\)\{/gm)].map(x => x[1]);
ok(wkeys.length === 25, `виджетов определено: ${wkeys.length}`);
ok([...wids].every(id => wkeys.includes(id)), 'каждый WID имеет функцию в WIDGETS');
ok(wkeys.every(k => wids.has(k)), 'нет функций WIDGETS без WID в тексте');

const fspan = main.slice(main.indexOf('const FIGS={'), main.indexOf('const PARTS='));
const figKeys = new Set([...fspan.matchAll(/(?:^|\n)\s*(\d+):\(\)=>/g)].map(x => +x[1]));
ok([...figRefs].every(n => figKeys.has(n)), `все ${figRefs.size} ссылок FIG имеют генераторы`);
ok(figOrder.length === 36 && figOrder.every((n, i) => n === i + 1), `сквозная нумерация рисунков 1–${figOrder.length} без пропусков и сбоев`);
ok(figKeys.has(1) && figKeys.has(3) && figKeys.has(17), 'FIGS[1/3/17] (карта безопасности, циклограмма, Лейденфрост) определены');
ok(figKeys.has(30), 'FIGS[30] (архитектура ячейки) определён');
ok(figKeys.has(31), 'FIGS[31] (сечение секции радиатора) определён');
ok(figKeys.has(32) && figKeys.has(33) && figKeys.has(34) && figKeys.has(35) && figKeys.has(36), 'FIGS[32–36] (архитектуры РИФАР, цепочка 6 переделов, оснастка, многоплоскостная ПФ SUPReMO, физика межрёберного паза) определены');
ok(html.includes('ГОСТ 31311-2022'), 'R4: ГОСТ 31311-2022 присутствует');
ok([...figKeys].every(n => figRefs.has(n)), 'нет генераторов FIG без ссылки в тексте');

// xref-якоря ведут в существующие разделы своей части
const anchors = {};
PARTS.forEach(p => {
  const s = new Set(p.modules.map(m => m.id));
  s.add(p.summary.id || 'summary');
  anchors[p.id] = s;
});
const strs = [];
const walkS = v => {
  if (typeof v === 'string') strs.push(v);
  else if (Array.isArray(v)) v.forEach(walkS);
  else if (v && typeof v === 'object') Object.values(v).forEach(walkS);
};
walkS(PARTS);
const xrefs = strs.flatMap(s => [...s.matchAll(/data-go="(\d)\|([\w-]+)"/g)]);
const badX = xrefs.filter(x => !(anchors[x[1]] && anchors[x[1]].has(x[2])));
ok(badX.length === 0, `xref-якоря валидны (${xrefs.length} ссылок)`, badX.slice(0, 3).map(x => x[0]).join(', '));

// версия в колофоне и в R4 совпадает
const vCol = html.match(/Версия (\d+\.\d+) от/), vR4 = html.match(/версия (\d+\.\d+) от/);
ok(vCol && vR4 && vCol[1] === vR4[1], `версия едина: ${vCol && vCol[1]}`);

// --- 4. Глоссарий, дефекты, сценарии, DOE ---
ok(GLOSSARY.length === 67, `глоссарий: ${GLOSSARY.length} терминов`);
ok(Array.isArray(GLOSSARY_EN) && GLOSSARY_EN.length === GLOSSARY.length && GLOSSARY_EN.every(s => typeof s === 'string' && s.trim()),
   `EN-эквиваленты: ${GLOSSARY_EN ? GLOSSARY_EN.length : 0} из ${GLOSSARY.length}`);
ok(DEFECTS.length === 15, `дефектов в каталоге: ${DEFECTS.length}`);
const groups = Object.keys(DGROUPS).filter(g => g !== 'all');
ok(DEFECTS.every(d => d.length === 6 && groups.includes(d[1]) && d.every(x => String(x).trim())), 'поля дефектов заполнены, группы валидны');
ok(SCENARIOS.length === 8, `сценариев curves: ${SCENARIOS.length}`);
ok(DOE.factors.length === 5 && Object.keys(DOE.resp).length === 3 &&
   Object.values(DOE.resp).every(r => r.data.length === 5 && r.data.every(row => row.length === 3)),
   'DOE: 5 факторов, 3 отклика 5×3');

// матрица дробного плана в модуле 21: сбалансирована и E = A·B·C·D (I = ABCDE, рез. способн. V)
const m21 = PARTS[2].modules.find(m => m.id === 'm21');
const tbl = m21.blocks.find(b => b.t === 'table' && b.head && b.head[0] === 'Опыт');
let doeOk = false, doeNote = 'таблица не найдена';
if (tbl) {
  const sgn = ch => ch.trim() === '+' ? 1 : -1;
  const rows = tbl.rows.map(r => r.slice(1).map(sgn));
  const bal = [0, 1, 2, 3, 4].every(c => rows.filter(r => r[c] > 0).length === 8);
  const eCol = rows.every(r => r[4] === r[0] * r[1] * r[2] * r[3]);
  doeOk = rows.length === 16 && bal && eCol;
  doeNote = `строк=${rows.length} bal=${bal} E=ABCD:${eCol}`;
}
ok(doeOk, 'матрица 2^(5−1): 16 опытов, сбалансирована, E = A·B·C·D', doeNote);
ok(DEFECTS.every(d => wspan.includes('"' + d[0] + '"')), 'diagwiz: покрыты все 15 дефектов каталога в дереве мастера');
ok(html.includes('id="searchModal"') && main.includes('smBuildIndex'), 'глобальный поиск: модалка и индекс присутствуют');
ok(main.includes('h+=blockHTML(CAL('), 'финал части 4 рендерится через blockHTML (нет [object Object])');
ok(main.includes('Kз ≥ 100 %'), 'chamber: vкр защищён от отрицательных значений при переполнении');
ok(main.includes('&lt;'), 'поиск: запрос экранируется в сообщении о пустом результате');
ok(html.includes('.fig .fB{fill:#c4d8f2}'), 'печать: светлые пастельные заливки схем fB/fC/fA/fW');
ok(!/<text[^>]*\sfill=/.test(main.slice(main.indexOf('const FIGS={'), main.indexOf('const PARTS='))), 'FIGS: нет inline fill на <text> (печатный контраст номеров FIG 1)');
const r2txt = JSON.stringify(PARTS[3].modules.find(m => m.id === 'ref-formulas').blocks);
const r1txt = JSON.stringify(PARTS[3].modules.find(m => m.id === 'ref-ranges').blocks);
ok(r2txt.includes('vкр') && r2txt.includes('Aвент') && r2txt.includes('Ppk') && !r1txt.includes('"ч. 2"') && !r2txt.includes('"ч. 2"'), 'R1/R2: формулы 12–14 на месте, устаревших ссылок «ч. 2» нет');
ok(wspan.includes('aggregator(root)') && wspan.includes('qTake') && wspan.includes('vTake'), 'P10-4: агрегатор и кнопки переноса объёма на месте');

// --- 5. Числовые примеры и дефолты виджетов (независимый пересчёт) ---
near('доза 1,8 кг при ρ=2,4', 1.8 * 1000 / 2.4, 750, 0.01);
const vk = Math.PI * 80 * 80 / 4 * 300 / 1000;
near('камера Ø80×300', vk, 1507.96, 0.05);
near('заполнение 750 см³', 750 / vk * 100, 49.7, 0.05);
near('запирание 1200 см²×70 МПа×1,15', 70e6 * 1200e-4 * 1.15 / 9806.65, 985, 0.5);
// pq2: номинал D=80, Aг=500, аккумулятор 100% (константы виджета)
{
  const F = 502.7e3, VMAX = 8, K0 = 0.1856, G0 = 500, D = 80, G = 500;
  const Ap = Math.PI * D * D / 4, Pmax = F / Ap;
  const Qmax = Ap * VMAX / 1000, k = K0 * Math.pow(G0 / G, 2);
  const q2 = Pmax / (k + Pmax / (Qmax * Qmax)), Q = Math.sqrt(q2), P = k * q2, vg = Q * 1000 / G;
  near('pq2: расход Q', Q, 20.1, 0.1);
  near('pq2: давление рабочей точки', P, 75, 0.6);
  near('pq2: скорость в питателе', vg, 40.2, 0.2);
}
// vents: дефолт 650 см³ / 0,04 с / 270 м/с / 0,13 мм
{
  const a = 0.5 * 650 / (0.04 * 270 * 100);
  near('vents: площадь, см²', a, 0.3009, 0.001);
  near('vents: суммарная ширина, мм', a * 100 / 0.13, 231.5, 1);
}
// rpt и cpk: дефолты
near('RPT: DI по дефолтам', (2.66 - 2.58) / 2.66 * 100, 3.0, 0.01);
near('Cp/Cpk: Cp', (10.4 - 9.6) / (6 * 0.08), 1.67, 0.005);
near('Cp/Cpk: Cpk', Math.min(10.4 - 10.05, 10.05 - 9.6) / (3 * 0.08), 1.46, 0.005);
near('chamber: vкр на дефолте (D=80 мм, Kз=49,7 %)', 3.63 * Math.sqrt(80 / 1000) * (1 - 49.7 / 100), 0.52, 0.01);
{ const rpG = Math.max(1.5 * 16, 6), rpT = Math.max(1.3 * 16, 5.2), rpS = 1.69 * 16, rSum = 2 * 420, rF = 70 * rSum * 100 * 1.15 / 9806.65;
  ok(Math.abs(rpG - 24) < 1e-9 && Math.abs(rpT - 20.8) < 1e-9 && Math.abs(rpS - 27.04) < 0.01 && rSum === 840 && Math.round(rF) === 690 && Math.max(1.5 * 3, 6) === 6 && Math.abs(Math.max(1.3 * 3, 5.2) - 5.2) < 1e-9 && Math.round(70 * 1680 * 100 * 1.15 / 9806.65) === 1379, 'radiator: дефолты и граничный кейс пересчитаны (ГОСТ 24,0; EN 20,8; прочность 27,0 бар; 840 см²; 690 тс; минимумы 6,0/5,2 бар)'); }
const m15txt = JSON.stringify(PARTS[1].modules.find(m => m.id === 'm15').blocks);
ok(m15txt.includes('S-4A-1') && m15txt.includes('ISO 8062-3') && m15txt.includes('DRF'), 'm15: подраздел допусков NADCA 4A / ISO 8062-3 / DRF присутствует');
{ const oP = 28 / 32 * 100, oO = 0.85 * (oP / 100) * 0.94 * 100, oG = (3600 / 32) * 0.85 * 0.94, oY = 1.15 / 1.8 * 100, oR = 100 - oY, eP = 28 / 24 * 100;
  ok(Math.abs(oP - 87.5) < 1e-9 && Math.abs(oO - 69.9125) < 1e-9 && Math.round(oO * 10) / 10 === 69.9 && Math.abs(oG - 89.8875) < 1e-9 && Math.round(oG) === 90 && Math.abs(oY - 63.8889) < 0.0001 && Math.abs(oR - 36.1111) < 0.0001 && (2.5 > 1.8) && eP > 100, 'oee: дефолты пересчитаны (OEE 69,9 %; P 87,5 %; 90 шт./ч; Yмет 63,9 %; возврат 36,1 %) и граничные кейсы (mотл>mдозы, tц<tидеал)'); }
const m12txt = JSON.stringify(PARTS[1].modules.find(m => m.id === 'm12').blocks);
const r4txt = JSON.stringify(PARTS[3].modules.find(m => m.id === 'ref-sources').blocks);
ok(m12txt.includes('heat checking') && m12txt.includes('60 000–200 000') && m12txt.includes('325–375') && r4txt.includes('Uddeholm') && r2txt.includes('OEE') && r2txt.includes('Yмет'), 'm12/R4/R2: ресурс и термоусталость, Uddeholm, формулы OEE/Yмет на месте');
ok(m15txt.includes('DCTG 6–9') && m15txt.includes('±0,05 мм') && main.includes('labY') && main.includes('yldOk'), 'audit v4.1: DCTG 6–9 и Precision ±0,05 в m15; де-коллизия подписей doe, выборочная невалидность oee');
// shotsim: дефолт sw=30, v2=4,5; окно v1 согласовано с учебником (0,1–0,6)
ok(main.includes('v1>=0.1&&v1<=0.6') && !main.includes('окно 0,2–0,6'), 'shotsim: окно v1 = 0,1–0,6 как в тексте');
near('shotsim: t заполнения', 180 / 4.5, 40, 0.001);
near('shotsim: конец заполнения, %', 30 + Math.min(55, Math.max(18, 160 / 4.5)), 65.56, 0.01);
// warmsim: дефолт T0=25, Tраб=230, предпрогрев (τ=4)
{
  const T = n => 25 + (230 - 25) * (1 - Math.exp(-n / 4));
  ok(T(5) < 180 && T(6) >= 180, `warmsim: первый вход в окно на цикле 6 (T5=${T(5).toFixed(1)}, T6=${T(6).toFixed(1)})`);
  ok(Math.abs(T(14) - 230) > 5 && Math.abs(T(15) - 230) <= 5, `warmsim: стабилизация к циклу 15 (Δ15=${Math.abs(T(15) - 230).toFixed(1)} °C)`);
}
// Пакет A (аудит P0): дубликаты глоссария, печать из тёмной темы, goGlossary, warmsim/oee, Рис. 6, шапка/pq2
{
  const gSet = new Set(GLOSSARY.map(g => g[0].toLowerCase().trim()));
  const enSet = new Set(GLOSSARY_EN.map(s => s.toLowerCase().trim()));
  ok(gSet.size === GLOSSARY.length && enSet.size === GLOSSARY_EN.length, 'глоссарий: нет дубликатов терминов (RU и EN)');
  ok(html.includes('.fig .fG{fill:#c7f0d9}') && html.includes('.fig .fD{fill:#f7c8cf}') && html.includes(':root,body,body[data-part]{--bg:#fff'), 'печать: CSS-переменные и пастельные заливки fG/fD/fM/fDim заданы в @media print');
  ok(!main.slice(0, main.indexOf('const PARTS=')).includes('10–60 мс'), 'Рис. 6: диапазон заполнения согласован с текстом (нет 10–60 мс)');
  ok(main.includes('function goGlossary(') && main.includes('else if(Tw>260)') && main.includes('const cls=perf>100?"b-warn"') && main.includes('окно процесса'), 'пакет A: goGlossary, предупреждения warmsim/oee, окно процесса pq2');
  ok(!html.includes('.parts.overflows{') && html.includes('.parts{grid-template-columns:repeat(2,minmax(0,1fr))') && html.includes('handbookNav.select(pid)'), 'GA-01: доступ ко всем частям без маски');
}
// Пакет B + D (аудит P1/P3): инженерные блоки, R1/R2/R4, многословный поиск, linkTerms, aggregator 10, трекер CONTROL
{
  const pTxt = JSON.stringify(PARTS);
  ok(pTxt.includes('EN 869') && pTxt.includes('ISO 11612') && pTxt.includes('15–25 мм') && pTxt.includes('blow-by') && pTxt.includes('0,8–2,5 мм') && pTxt.includes('Лейденфроста') && pTxt.includes('Чворинова'), 'пакет B1: углубления m0/m3/m5-6/m11/m13/m14 на месте');
  ok(r1txt.includes('HFC / HFDU') && r1txt.includes('EN 442-1') && r1txt.includes('DCTG 6–9') && r2txt.includes('1,69·Pраб') && r4txt.includes('EN 869') && r4txt.includes('ASTM E2973-22') && r4txt.includes('ГОСТ 26645-85'), 'пакет B2: справочники R1/R2/R4 синхронизированы');
  ok(main.includes('const LINK_TERMS=[') && main.includes('toks.every(') && main.includes('kind:"Рисунок"') && main.includes('kind:"Интерактив"') && main.includes('kind:"Формула"') && main.includes('id="agSample"') && main.includes('function flashBtn(') && main.includes('function syncCtrlUI('), 'пакет D: многословный поиск с формулами/рисунками/виджетами, LINK_TERMS, aggregator 10, flashBtn и трекер CONTROL');
}
// Пакет C (аудит P2): 3 новых рисунка (1/3/17), 8 сценариев curves, виджеты alloypick и dfmcalc
{
  const std127 = 0.25 + ((127 - 25.4) / 25.4) * 0.025;
  const prec127 = 0.05 + ((127 - 25.4) / 25.4) * 0.025;
  near('dfmcalc: NADCA Standard 127 мм', std127, 0.35, 0.001);
  near('dfmcalc: NADCA Precision 127 мм', prec127, 0.15, 0.001);
  ok(wspan.includes('alloypick(root)') && wspan.includes('dfmcalc(root)') && wspan.includes('Magsimal-59') && SCENARIOS.some(s => s.key === 'flash') && SCENARIOS.some(s => s.key === 'wave') && SCENARIOS.some(s => s.key === 'pga'), 'пакет C: виджеты alloypick и dfmcalc, +3 сценария curves (flash/wave/pga)');
}
// Специализация РИФАР (этапы 1–3): 4 линейки, 4 схемы (32/33/35/36), 3 тренажёра, маршруты по ролям
{
  const pTxt = JSON.stringify(PARTS);
  ok(pTxt.includes('АК12М2') && pTxt.includes('EN AB-46100') && pTxt.includes('CORREX') && pTxt.includes('КАНВ') && pTxt.includes('RIFAR Alum') && pTxt.includes('RIFAR Base') && pTxt.includes('RIFAR Monolit') && pTxt.includes('RIFAR SUPReMO') && pTxt.includes('84514') && pTxt.includes('ITW Gema'), 'РИФАР этап 1: АК12М2/CORREX, 4 архитектуры Alum/Base/Monolit/SUPReMO и заводская специфика на месте');
  ok(wspan.includes('radwatt(root)') && wspan.includes('radatlas(root)') && wspan.includes('radcases(root)') && wspan.includes('RPRESETS') && wspan.includes('agRadSample') && html.includes('id="roleSel"') && main.includes('const ROLES={') && main.includes('hpdc-role'), 'РИФАР этап 3: тренажёры radwatt/radatlas/radcases, пресеты radiator, пример aggregator и маршруты по ролям');
  const rwNom = 70 / (0.35 + 0.00158 * 2);
  const rwBad = 70 / (0.35 / (1 - 0.013 * 10) + 0.00158 * (30 + 9 + 6));
  near('radwatt: номинал (δ=2 мкм, 180 °C, 85 МПа, недолив 0)', rwNom, 198.2, 0.2);
  ok(rwBad < 155 && (200 - rwBad) / 200 * 100 > 22, `radwatt: деградация при зазоре+недоливе (${rwBad.toFixed(1)} Вт, потеря > 22 %)`);
  const m27txt = JSON.stringify(PARTS[3].modules.find(m => m.id === 'm27').blocks);
  ok(m27txt.includes('1,42 кг') && m27txt.includes('1,84 кг') && m27txt.includes('2,10 кг') && m27txt.includes('191 Вт') && m27txt.includes('ECOBUILD') && m27txt.includes('pH 8,3–9,2') && m27txt.includes('4,7 Вт/(м·К)') && m27txt.includes('Fe₂Al₅') && !wspan.includes('196 Вт') && !fspan.includes('196 Вт'), 'Этап 1 сверки (РИФАР 2025–2026 + 4 статьи): точные массы/мощности, полубиметалл Base, pH 8,3–9,2, λ/пористость и Fe₂Al₅');
  const m3txt = JSON.stringify(PARTS[0].modules.find(m => m.id === 'm3').blocks);
  const m22txt = JSON.stringify(PARTS[3].modules.find(m => m.id === 'm22').blocks);
  const m24txt = JSON.stringify(PARTS[3].modules.find(m => m.id === 'm24').blocks);
  ok(m3txt.includes('680–710 °C') && m3txt.includes('92–115 Вт/(м·К)') && m22txt.includes('400 °C / 0,5 ч') && m22txt.includes('Gomes et al.') && m24txt.includes('Aural-5') && wspan.includes('680–710 °C'), 'Этап 2 сверки (Rheinfelden Silafont-36 + Gomes 2024 + Cantú-Fernández 2024): заливка 680–710 °C, T5/T6/T7, Aural-5 F');
  const m2txt = JSON.stringify(PARTS[0].modules.find(m => m.id === 'm2').blocks);
  const m4txt = JSON.stringify(PARTS[0].modules.find(m => m.id === 'm4').blocks);
  const m7txt = JSON.stringify(PARTS[0].modules.find(m => m.id === 'm7').blocks);
  const m8txt = JSON.stringify(PARTS[0].modules.find(m => m.id === 'm8').blocks);
  const m13txt = JSON.stringify(PARTS[1].modules.find(m => m.id === 'm13').blocks);
  const m14txt = JSON.stringify(PARTS[1].modules.find(m => m.id === 'm14').blocks);
  ok(m2txt.includes('18/16/13') && m2txt.includes('ISO 4406') && m4txt.includes('Mg₃N₂') && m4txt.includes('Bogdanoff') && m7txt.includes('Kohlstädt') && m8txt.includes('6,8 %') && m8txt.includes('~75 %') && m12txt.includes('Cool-Spray') && m13txt.includes('Cuadrado') && m14txt.includes('1,4 с') && vCol[1] === '4.3', 'Этап 3 сверки и v4.3: ISO 4406, Ar/N₂ бифильмы, 3D CFD vкр, вакуум/усталость, Cool-Spray, Лейденфрост, Kowalczyk');
}


// ILL-04. Те же функции, которые вызывают рисунки и виджеты пособия.
{
  const start = main.indexOf("const ILL=(()=>{");
  const end = main.indexOf("const FIGS={", start);
  const ill = vm.runInNewContext(main.slice(start, end) + "\nILL");
  const first = ill.stage(), second = ill.stage();
  const ids = s => [...s.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const check = ok;
  check(!/NaN|undefined|Infinity/.test(first) && first.includes('role="img"'), "ILL-04 · роль и конечные координаты");
  check(ids(first).length > 0 && ids(first).every(id => !ids(second).includes(id)), "ILL-04 · независимые SVG для урока и печати");

  for (const [compare, fixed] of [["motion", "high"], ["motion", "low"], ["volume", "high"]]) {
    const s = {compare, fixed};
    const before = ill.airFrame(s, false), after = ill.airFrame(s, true);
    check(Math.abs(after - before - 0.001) < 1e-8, "HP07 · соседние кадры " + compare + fixed);
    check(!ill.hpDraw({...s, t: before}).includes('data-pocket=') &&
      ill.hpDraw({...s, t: after}).includes('data-pocket='), "HP07 · момент захвата " + compare + fixed);
  }
  const warm = ill.warmSeries(25, 230, 4), cold = ill.warmSeries(25, 230, 12);
  check(warm.entry === 6 && warm.stable === 15 && cold.entry === 17 && cold.stable === -1, "HP15 · независимые события прогрева");
  check(ill.warmSeries(25, 300, 4).stable < 0 && ill.warmSeries(25, 150, 4).entry < 0, "HP15 · цель вне окна");
  check(!/первый годный цикл/i.test(main) && main.includes("Допуск серии не подтверждён"), "HP15 · модель не выдаёт допуск");

  // ILL-05.1 · независимые контрольные точки и границы режимов.
  const shot = ill.injection;
  const travel = [0, 144, 150, 174, 255, 268.5, 268.5];
  check(shot.length === travel.length && shot.every((s, i) => s.x === travel[i]),
    "HP08 · ход по интегралу скорости с разгоном и торможением");
  check(shot[2].ms === 500 && shot[2].v === .3 && shot[3].v === 4.5 &&
    shot[5].ms - shot[2].ms === 34 && shot[5].v === 0, "HP08 · разгон и заполнение за 34 мс");
  check(shot.every((s,i) => ill.sceneFrame(8,i).includes('data-switch="true"') === (i === 2)),
    "HP08 · выделение питателя только при переключении");
  check(shot[5].p === 20 && shot[6].p === 80 && shot[6].ms - shot[5].ms === 80 &&
    ill.feedState(0).early === shot[5].p && ill.feedState(80).early === shot[6].p,
    "HP08 → HP11 · единое начало отсчёта и давление у поршня");
  const gate = ill.feedState(165);
  check(ill.feedState(164.99).open && !gate.open && gate.core &&
    gate.early === 80 && gate.late === 20, "HP11 · потеря связи при 165 мс");
  check(ill.feedState(200).late === 48 && ill.feedState(240).late === 80 &&
    !ill.feedState(240).open, "HP11 · поздний подъём не открывает питатель");
  check(gate.pin === 0 && Math.abs(ill.feedState(200).pin - 35/75) < 1e-10 &&
    ill.feedState(240).pin === 1 && ill.feedState(299).core && !ill.feedState(300).core,
    "HP19 · штифт проходит ход до затвердевания ядра");
  check([0,80,160,165,200,240,300].every((ms,i) => {
    const view = ill.sceneFrame(19,i);
    const flag = 'data-gate="'+(ms<165?'open':'closed')+'"';
    return ill.sceneRow(11,i)[0] === String(ms) && ill.sceneRow(19,i)[0] === String(ms) &&
      ill.sceneFrame(11,i).includes(flag) && view.split(flag).length === 3 &&
      view.split('data-pin="local"').length === 2;
  }), "HP11 ↔ HP19 · оба разреза и график следуют одним событиям");
  check([0,1,2].every(i => {
    const wet = ill.sceneFrame(17,i);
    return wet.includes("data-vapour") === (i===2) && !wet.includes("°C") &&
      wet.includes("Прямого контакта нет") === (i===2);
  }), "HP17 · паровая прослойка только в третьем опыте, без численной уставки");
  for (const [n,count] of [[8,7],[11,7],[17,3],[19,7]]) {
    const frames = Array.from({length:count}, (_,i) => ill.sceneFrame(n,i));
    const print = ill.printScene(n);
    const joined = frames.join("")+print;
    const allIds = ids(joined);
    check(frames.every(s => s.split('role="img"').length===3) && !/NaN|undefined|Infinity/.test(joined) &&
      allIds.length>0 && new Set(allIds).size===allIds.length &&
      [...joined.matchAll(/url\(#([^)]+)\)/g)].every(m => allIds.includes(m[1])),
      "HP"+n+" · все кадры, уникальные ID и доступные разрезы");
    check(print.includes('<table>') && print.split('<tr>').length===count+2 &&
      print.includes('iSheet') && !print.includes('<button'), "HP"+n+" · печать фаз и исходных данных");
  }

  // ILL-05.3. Сравнение с независимым пересечением по расходу методом бисекции.
  const base={qD:80,qG:500,qA:100,qV:650};
  const calc=(v={})=>ill.pqModel({...base,...v});
  const plot=ill.pqPlot(calc());
  check(plot.includes(">P, МПа</text>") && plot.includes(">Q², (л/с)²</text>"), "HP13 · подписи осей P и Q²");
  check(plot.includes('data-band="both"') && calc().both.join() === '12.5,30', "HP13 · номинальное окно по расходу");
  for (const [d,g,a] of [[80,500,100],[80,280,100],[80,850,100],[64,500,100],[80,500,72],[110,900,60],[60,250,100]]) {
    const m=calc({qD:d,qG:g,qA:a});
    const area=Math.PI*(d/2)**2;
    const machine=q=>5027*a/area*(1-(1000*q/(8*area))**2);
    const die=q=>46400*(q/g)**2;
    let low=0,high=area*.008;
    for(let i=0;i<60;i++){
      const mid=(low+high)/2;
      if(machine(mid)>die(mid))low=mid;else high=mid;
    }
    const label="HP13 · "+[d,g,a].join("/");
    check(Math.abs(m.q-low)<1e-8 && Math.abs(m.q2-low**2)<1e-7 &&
      Math.abs(m.p-die(low))<1e-8 && Math.abs(m.t-650/low)<1e-8 && Math.abs(m.vg-1000*low/g)<1e-8,label+" · пересечение и единицы");
    const svg=ill.pqPlot(m,"both",true),scale=ill.pqScale(m);
    const point=svg.match(/<circle cx="([^"]+)" cy="([^"]+)" [^>]+data-point="pq"/);
    check(point && Math.abs(Number(point[1])-scale.x(low**2))<.006 &&
      Math.abs(Number(point[2])-scale.y(machine(low)))<.006 &&
      Math.abs(scale.x(4*low**2)-scale.x(0)-4*(scale.x(low**2)-scale.x(0)))<1e-8,label+" · положение маркера на шкале Q²");
  }
  const vol=calc({qV:250});
  check(vol.q===calc().q && vol.p===calc().p && vol.t<20 && !vol.timeOK && vol.speedOK &&
    vol.both[0]===vol.both[1], "HP13 · при 250 см³ окно сжимается до единственного расхода");
  check(!ill.pqPlot(calc({qV:50})).includes('data-band') && !calc({qV:5000}).inWindow &&
    calc({qV:3000}).both.join()==="30,30", "HP13 · пустое окно и общая верхняя граница");
  for(const [id,value] of [["qD",59],["qG",251],["qA",101],["qV",0],["qV",""],["qV",null],["qV","75abc"],["qV",5001]]){
    const sample=calc({[id]:value});
    check(!sample.ok && sample.id===id && !ill.pqPlot(sample) && !("q" in sample),"HP13 · снятие результата при "+id+" = "+String(value));
  }
// ILL-06. Проверка всех состояний, включая невидимые на экране при печати.
  for(const [n,names] of [[2, ["Заливка", "Заполнение"]], [12, ["1 · Отливка", "2 · Подвод", "3 · Перелив", "4 · Исключить"]], [16, ["Недостаток", "Норма", "Избыток"]], [18, ["Округлая", "Разветвлённая", "Смешанная"]], [34, ["Алюминий", "Биметалл"]], [35, ["Сомкнуто", "После отвода", "Зазор"]], [36, ["Форма и отливка", "Порошок и грунт"]]]){
    const paper=ill.printCut(n),seen=new Set(ids(paper));
    check(seen.size===ids(paper).length && (paper.match(/class="iPair"/g)||[]).length===names.length,`ILL-06 · ${n} · печать`);
    names.forEach((name,i)=>{
      const s=ill.cutFrame(n,i);
      check(s.includes(name) && paper.includes(name) && (s.match(/role="img"/g)||[]).length>=2,`ILL-06 · ${n} · ${name}`);
      check(ids(s).every(id=>!seen.has(id)) && [...s.matchAll(/url\(#([^)]+)\)/g)].every(m=>ids(s).includes(m[1])),`ILL-06 · ${n} · локальные заливки`);
      check(!/NaN|Infinity|undefined/.test(s+paper) && paper.includes('Проверка'),`ILL-06 · ${n} · геометрия и пояснения`);
    });
  }

// ILL-07. Проверка всех состояний, включая невидимые на экране при печати.
  for(const [n,names] of [[1, ["Ограждение", "Движение", "Выброс"]], [4, ["8 % Si", "12,6 % Si", "17 % Si"]], [9, ["Откачка", "Отсечка"]], [10, ["Время", "Плато"]], [14, ["Разогрев", "Установившийся цикл"]], [24, ["A · Поры", "B · Спай", "C · Усадка", "D · Включение"]], [25, ["2 из 3", "Разные стороны", "За 3σ", "Серия", "Тренд"]], [27, ["GISS", "RheoMetal", "SEED", "Тиксо"]], [30, ["Защита", "Статус"]], [32, ["Рабочее", "Испытательное", "Разрушение"]]]){
    const paper=ill.printCut(n),seen=new Set(ids(paper));
    check(seen.size===ids(paper).length && (paper.match(/class="iPair"/g)||[]).length===names.length,`ILL-07 · ${n} · печать`);
    names.forEach((name,i)=>{
      const s=ill.cutFrame(n,i);
      check(s.includes(name) && paper.includes(name) && (s.match(/role="img"/g)||[]).length>=2,`ILL-07 · ${n} · ${name}`);
      check(ids(s).every(id=>!seen.has(id)) && [...s.matchAll(/url\(#([^)]+)\)/g)].every(m=>ids(s).includes(m[1])),`ILL-07 · ${n} · локальные заливки`);
      check(!/NaN|Infinity|undefined/.test(s+paper) && paper.includes('Проверка'),`ILL-07 · ${n} · геометрия и пояснения`);
    });
  }
check(ill.spcG([.2,2.4,.8,2.7]).join(',')==='2,4' && !ill.spcG([2.4,.8,-2.7]).length,'HP25 · три последние позиции, одна сторона');
  check(ill.spcG([-2.4,.8,-2.7]).join(',')==='1,3' && !ill.spcG([2,.8,2.7]).length,'HP25 · нижняя граница и точное равенство');
  const curves=ill.cycleProfile;
  check(curves.v.actual[1][0]-curves.v.target[1][0]===5 && Math.abs(curves.v.actual[2][1]-curves.v.target[2][1]+.7)<1e-10 && curves.p.actual[3][1]-curves.p.target[3][1]===-6,'HP10 · независимые отклонения');
  check(ill.cutFrame(32,2).includes('≥ 250') && ill.cutFrame(32,0).includes('≤ 20') && ill.printCut(32).includes('pdf#page=34'),'HP32 · границы и источник');
  check(ill.cutFrame(24,0).includes('Учебные условные знаки') && ill.cutFrame(24,3).includes('Без оценки класса'),'HP24 · ограничение в поле рисунка');

// ILL-08. Проверка всех состояний, включая невидимые на экране при печати.
  for(const [n,names] of [[3, ["Цикл", "Впрыск крупно"]], [5, ["Равновесная растворимость"]], [6, ["Ниже", "В окне", "Выше"]], [20, ["Галтель", "Бобышка", "Ребро", "Уклон и припуск"]], [21, ["Доза", "Первая фаза", "Переключение", "Вторая фаза", "Серия"]], [22, ["Гипотеза", "Серия"]], [23, ["Герметичность", "Внутренние дефекты", "Структура"]], [26, ["Вздутие", "Пластичность", "Шов"]], [28, ["Одинаковый габарит"]], [29, ["С предпрогревом", "Холодный старт"]], [31, ["Алюминиевая секция", "Полный биметалл"]], [33, ["Течь", "Шов", "Покрытие"]]]){
    const paper=ill.printCut(n),seen=new Set(ids(paper));
    check(seen.size===ids(paper).length && (paper.match(/class="iPair"/g)||[]).length===names.length,`ILL-08 · ${n} · печать`);
    names.forEach((name,i)=>{
      const s=ill.cutFrame(n,i);
      check(s.includes(name) && paper.includes(name) && (s.match(/role="img"/g)||[]).length>=2,`ILL-08 · ${n} · ${name}`);
      check(ids(s).every(id=>!seen.has(id)) && [...s.matchAll(/url\(#([^)]+)\)/g)].every(m=>ids(s).includes(m[1])),`ILL-08 · ${n} · локальные заливки`);
      check(!/NaN|Infinity|undefined/.test(s+paper) && paper.includes('Проверка'),`ILL-08 · ${n} · геометрия и пояснения`);
    });
  }
  check(ill.cutFrame(3,0).includes('32 с') && ill.cutFrame(3,1).includes('40 мс'),'HP03 · фрагмент входит в такт');
  check(ill.cutFrame(5).includes('0,69 / 0,036 ≈ 19'),'HP05 · одна температура');
  check(ill.cutFrame(20,1).includes('(D − d) / 2'),'HP20 · стенка бобышки');
  for(const [i,tau] of [4,12].entries()){
   const {entry,stable}=ill.warmSeries(25,230,tau),frame=ill.cutFrame(29,i);
   check(frame.includes('Цикл '+entry) && frame.includes(stable<0?'Пока нет':'Цикл '+stable) && frame.includes('Нет допуска'),'HP29 · синхронизация с M12 · '+tau);
  }
  check(ill.printCut(33).includes('#p3-m19') && ill.printCut(29).includes('#p2-m12'),'HP33 и HP29 · переходы к урокам');
  check(ill.cutFrame(31,1).includes('Вода ↔ Сталь'),'HP31 · граница воды');

}

console.log(`\nИтого: ${passes} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
