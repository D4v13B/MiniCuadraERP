const pptxgen = require('pptxgenjs');
// apply_theme.js (skill pptx) escribe los colores del tema; opcional: APPLY_THEME=/ruta/apply_theme.js
const applyTheme = process.env.APPLY_THEME ? require(process.env.APPLY_THEME).applyTheme : async () => {};

const path = require('path');
const ROOT = path.resolve(__dirname, '../..') + '/';
const IMG = ROOT + 'docs/presentation/img/';
const OUT = ROOT + 'docs/presentation/CuadraERP.pptx';

const THEME = {
  name: 'CuadraERP',
  headFontFace: 'Calibri',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '0F172A', lt1: 'FFFFFF', dk2: '13233A', lt2: 'F1F5F9',
    accent1: '0F766E', accent2: '14B8A6', accent3: 'F59E0B', accent4: '64748B', accent5: 'CCFBF1', accent6: 'E11D48',
    hlink: '0F766E', folHlink: '64748B',
  },
};
const H = THEME.colors;

const pres = new pptxgen();
pres.layout = 'LAYOUT_16x9'; // 10 x 5.625
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = 'CuadraERP — Proyecto final Tópicos Especiales II';
pres.author = 'David';
const C = pres.SchemeColor;

pres.defineSlideMaster({
  title: 'DARK',
  background: { color: H.dk2 },
  objects: [],
  slideNumber: { x: 9.3, y: 5.25, w: 0.5, h: 0.25, color: H.accent4, fontSize: 10 },
});
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: H.lt1 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.45, y: 0.25, w: 9.1, h: 0.6, fontSize: 26, bold: true, color: C.text1, valign: 'middle', margin: 0 }, text: '' } },
    { text: { text: 'CuadraERP · Tópicos Especiales II · UTP 2026', options: { x: 0.45, y: 5.22, w: 5, h: 0.25, fontSize: 9, color: C.accent4, margin: 0 } } },
  ],
  slideNumber: { x: 9.3, y: 5.22, w: 0.3, h: 0.25, color: H.accent4, fontSize: 9 },
});

const txt = (slide, text, o) => slide.addText(text, { isTextBox: true, margin: 0, ...o });
const card = (slide, x, y, w, h, fill, name) =>
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill }, line: { color: fill, width: 0 }, objectName: name });

// ───────────────────────── 1. Problema → Outcome
pres.addSection({ title: 'Problema y outcome' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Problema y outcome' });
  txt(s, 'CuadraERP', { x: 0.5, y: 0.4, w: 4.6, h: 0.8, fontSize: 40, bold: true, color: C.background1, objectName: 'Título' });
  txt(s, 'Un solo lugar para operar y contabilizar, con una IA que respeta tus permisos', { x: 0.5, y: 1.15, w: 4.4, h: 0.75, fontSize: 16, color: C.accent2, italic: true, objectName: 'Subtítulo' });
  const rows = [
    ['Antes', 'Hojas de cálculo y sistemas aislados: datos duplicados, cierres lentos, riesgo NIIF'],
    ['Después', 'Venta → factura → inventario → asiento en una sola transacción, multiempresa con RLS'],
    ['IA', 'Asistente con RAG + MCP: consulta y propone acciones con los mismos permisos del usuario'],
  ];
  rows.forEach(([k, v], i) => {
    const y = 2.15 + i * 0.85;
    card(s, 0.5, y, 4.4, 0.72, '1C3150', `Tarjeta ${k}`);
    txt(s, k, { x: 0.68, y: y + 0.08, w: 1.0, h: 0.56, fontSize: 13, bold: true, color: i === 2 ? C.accent3 : C.accent2, valign: 'middle' });
    txt(s, v, { x: 1.65, y: y + 0.06, w: 3.15, h: 0.6, fontSize: 11.5, color: C.background1, valign: 'middle' });
  });
  s.addImage({ path: IMG + 'crop-dashboard.png', x: 5.2, y: 0.55, w: 4.35, h: 2.58, objectName: 'Captura dashboard', altText: 'Tablero de CuadraERP con KPIs y ventas de 14 días' });
  const stats = [['5', 'servicios'], ['151', 'pruebas'], ['12', 'PRs revisados']];
  stats.forEach(([n, l], i) => {
    const x = 5.2 + i * 1.48;
    txt(s, n, { x, y: 3.4, w: 1.35, h: 0.6, fontSize: 30, bold: true, color: C.accent2, align: 'left' });
    txt(s, l, { x, y: 3.98, w: 1.35, h: 0.3, fontSize: 11, color: C.background2 });
  });
  txt(s, 'David · Tópicos Especiales II · UTP — FISC · 2026', { x: 0.5, y: 5.1, w: 6, h: 0.3, fontSize: 10, color: C.accent4 });
  s.addNotes(
    '[≈35 s] Las PYMES con varias razones sociales trabajan con hojas de cálculo y sistemas que no se hablan: datos duplicados, cierres lentos y riesgo al cumplir NIIF. ' +
      'CuadraERP resuelve eso: en un solo lugar, el vendedor factura y en la misma transacción se descuenta el inventario y se genera el asiento contable, aislado por empresa con Row Level Security en PostgreSQL. ' +
      'Encima hay un asistente de IA que consulta datos reales y propone acciones, pero con exactamente los mismos permisos del usuario. Son 5 servicios, 151 pruebas automatizadas y 12 pull requests revisados.',
  );
}

// ───────────────────────── 2. Arquitectura original vs final
pres.addSection({ title: 'Arquitectura' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Arquitectura' });
  s.addText('Arquitectura: original vs. final', { placeholder: 'title' });
  // Original (984x1636)
  const oh = 3.75, ow = (oh * 984) / 1636;
  txt(s, 'Original (entregado)', { x: 0.45, y: 0.92, w: 2.6, h: 0.24, fontSize: 11, bold: true, color: C.accent4 });
  card(s, 0.45, 1.2, ow + 0.2, oh + 0.2, 'F1F5F9', 'Marco original');
  s.addImage({ path: ROOT + 'docs/architecture/original.png', x: 0.55, y: 1.3, w: ow, h: oh, objectName: 'Diagrama original', altText: 'Diagrama de arquitectura original entregado al profesor' });

  // Final (nativo)
  const X0 = 3.25, W = 6.3;
  txt(s, 'Final (construido) · en ámbar lo que cambió', { x: X0, y: 0.92, w: W, h: 0.24, fontSize: 11, bold: true, color: C.accent4 });
  const layers = [
    ['Usuarios', [['Ventas / POS', 0], ['Admin / Contador', 0], ['Cliente MCP externo', 2]]],
    ['Presentación', [['bussiness-frontend · React', 0], ['Guías VitePress = corpus RAG', 3]]],
    ['Aplicación', [['ai-orchestrator · RAG + tools', 0], ['cuadra-mcp · HTTP + stdio', 2], ['bussiness-api · Express + Zod', 0]]],
    ['Datos y externos', [['Postgres + pgvector · RLS', 0], ['Redis opc.', 0], ['OpenAI', 0], ['Keycloak OIDC', 1]]],
  ];
  layers.forEach(([name, boxes], r) => {
    const y = 1.22 + r * 0.7;
    txt(s, name, { x: X0, y, w: 1.05, h: 0.58, fontSize: 10, bold: true, color: C.accent4, valign: 'middle' });
    const bx = X0 + 1.1, bw = W - 1.1, gap = 0.1;
    const w = (bw - gap * (boxes.length - 1)) / boxes.length;
    boxes.forEach(([label, chg], i) => {
      const x = bx + i * (w + gap);
      const changed = chg > 0;
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x, y, w, h: 0.58, rectRadius: 0.06,
        fill: { color: changed ? 'FEF3C7' : 'F0FDFA' },
        line: { color: changed ? H.accent3 : H.accent2, width: 1.25 },
        objectName: `Caja ${label}`,
      });
      txt(s, label, { x: x + 0.06, y, w: w - (changed ? 0.32 : 0.12), h: 0.58, fontSize: 10, color: C.text1, valign: 'middle', align: 'center' });
      if (changed) {
        s.addShape(pres.shapes.OVAL, { x: x + w - 0.27, y: y + 0.05, w: 0.22, h: 0.22, fill: { color: H.accent3 }, line: { color: H.accent3 }, objectName: `Marca ${chg}` });
        txt(s, String(chg), { x: x + w - 0.27, y: y + 0.05, w: 0.22, h: 0.22, fontSize: 9, bold: true, color: C.background1, align: 'center', valign: 'middle' });
      }
    });
  });
  const changes = [
    'SAML/OIDC → OIDC con Keycloak (PKCE); SAML fuera del MVP',
    'MCP con dos transportes: orquestador (HTTP) y clientes externos (stdio + API key)',
    'Las guías de usuario son el corpus del RAG (pgvector, umbral medido 0.45)',
  ];
  changes.forEach((c, i) => {
    const y = 4.15 + i * 0.3;
    s.addShape(pres.shapes.OVAL, { x: X0, y: y + 0.03, w: 0.2, h: 0.2, fill: { color: H.accent3 }, line: { color: H.accent3 }, objectName: `Leyenda ${i + 1}` });
    txt(s, String(i + 1), { x: X0, y: y + 0.03, w: 0.2, h: 0.2, fontSize: 8, bold: true, color: C.background1, align: 'center', valign: 'middle' });
    txt(s, c, { x: X0 + 0.3, y, w: W - 0.3, h: 0.27, fontSize: 11, color: C.text1, valign: 'middle' });
  });
  s.addNotes(
    '[≈50 s] A la izquierda está el diagrama original que entregué; a la derecha, lo que quedó construido. Los cambios están marcados en ámbar. ' +
      'Uno: de identidad implementamos OIDC con Keycloak y PKCE; SAML quedó fuera del MVP porque los IdP corporativos también exponen OIDC. ' +
      'Dos: el servidor MCP tiene dos transportes, HTTP para nuestro orquestador y stdio para que un cliente externo como Claude Desktop use el ERP con una API key. ' +
      'Tres: las guías de usuario son además el corpus del RAG. ' +
      'Lo que no cambió es el principio central: bussiness-api es la única capa de negocio. El MCP no toca la base de datos, y la IA llega a la API con el JWT del usuario. ' +
      'El modelo de datos con su diagrama ER está en la spec 04.',
  );
}

// ───────────────────────── 3. SDD + multiagentes + entregables
pres.addSection({ title: 'Cómo se construyó' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Cómo se construyó' });
  s.addText('Spec Driven Development con 6 agentes de IA', { placeholder: 'title' });
  const steps = ['Spec', 'Issue', 'Rama', 'Tests', 'PR', 'Review', 'Merge'];
  const sw = 1.24;
  steps.forEach((t, i) => {
    s.addShape(pres.shapes.CHEVRON, { x: 0.45 + i * (sw + 0.07), y: 1.05, w: sw, h: 0.5, fill: { color: i === 5 ? H.accent3 : H.accent1 }, line: { color: i === 5 ? H.accent3 : H.accent1 }, objectName: `Paso ${t}` });
    txt(s, t, { x: 0.45 + i * (sw + 0.07) + 0.15, y: 1.05, w: sw - 0.3, h: 0.5, fontSize: 12, bold: true, color: C.background1, align: 'center', valign: 'middle' });
  });
  const agents = [['spec-writer', 'specs y AC'], ['backend-dev', 'API · BD · RLS'], ['frontend-dev', 'React (en paralelo)'], ['ai-engineer', 'MCP · RAG'], ['qa-tester', 'tests y CI'], ['code-reviewer', 'revisa cada PR']];
  agents.forEach(([n, d], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 0.45 + col * 1.72, y = 1.85 + row * 0.95;
    card(s, x, y, 1.6, 0.82, i === 5 ? 'FEF3C7' : 'F0FDFA', `Agente ${n}`);
    txt(s, n, { x: x + 0.12, y: y + 0.1, w: 1.4, h: 0.3, fontSize: 12, bold: true, color: i === 5 ? 'B45309' : C.accent1 });
    txt(s, d, { x: x + 0.12, y: y + 0.42, w: 1.4, h: 0.3, fontSize: 10.5, color: C.text1 });
  });
  txt(s, 'Entregables: specs 00–07 con matriz regla → AC · 10 issues + deuda · commits [agent:rol] · CHANGELOG · modelo de datos ER · CI en cada PR', {
    x: 0.45, y: 3.85, w: 5.05, h: 0.75, fontSize: 11, color: C.accent4,
  });
  const stats = [['151', 'pruebas automatizadas (Vitest + CI)'], ['12', 'PRs, cada uno revisado por un agente'], ['7 / 10', 'PRs #11–#21 con cambios en la 1.ª revisión'], ['99', 'hallazgos de revisión en #11–#21']];
  stats.forEach(([n, l], i) => {
    const y = 1.85 + i * 0.8;
    txt(s, n, { x: 5.85, y, w: 1.45, h: 0.62, fontSize: 28, bold: true, color: i === 2 ? 'B45309' : C.accent1, valign: 'middle' });
    txt(s, l, { x: 7.3, y, w: 2.25, h: 0.62, fontSize: 11.5, color: C.text1, valign: 'middle' });
  });
  s.addNotes(
    '[≈45 s] Trabajé con Spec Driven Development. Ninguna línea de código se escribió sin una spec: outcome, arquitectura, reglas de negocio con ID, API, modelo de datos y criterios de aceptación en Gherkin. ' +
      'Cada criterio tiene un test con su ID. Yo fui el director; definí seis agentes con rol. El de frontend trabajó en paralelo en un worktree aislado mientras otro hacía el MCP. ' +
      'Lo más valioso fue el code-reviewer, un agente independiente que revisó cada uno de los 12 PRs: en 7 de los 10 primeros pidió cambios en la primera revisión, por ejemplo un asiento contable que se podía modificar después de postear, o un límite de tokens que se evadía cortando la conexión. ' +
      'Repositorio, issues, PRs, CHANGELOG y modelo de datos están en GitHub.',
  );
}

// ───────────────────────── 4. IA: MCP + RAG + AI log
pres.addSection({ title: 'IA, MCP y RAG' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'IA, MCP y RAG' });
  s.addText('IA con los mismos permisos del usuario', { placeholder: 'title' });
  const ih = 4.15, iw = (ih * 780) / 1720;
  s.addImage({ path: IMG + 'crop-asistente.png', x: 0.45, y: 0.98, w: iw, h: ih, objectName: 'Captura asistente', altText: 'Panel del asistente con fuentes RAG y una acción propuesta ya ejecutada' });
  const X = 0.45 + iw + 0.35, W = 9.55 - X;
  const items = [
    ['RAG', 'Guías en pgvector; responde con citas [n]'],
    ['MCP', '14 tools sobre la API REST; nunca toca la BD'],
    ['Política', 'Tools filtradas por rol; escrituras con confirmación humana'],
    ['Límites', 'Mensajes por minuto y tokens por día por tenant'],
  ];
  items.forEach(([k, v], i) => {
    const y = 1.0 + i * 0.52;
    card(s, X, y, W, 0.44, 'F0FDFA', `Garantía ${k}`);
    txt(s, k, { x: X + 0.12, y, w: 0.95, h: 0.44, fontSize: 12, bold: true, color: C.accent1, valign: 'middle' });
    txt(s, v, { x: X + 1.05, y, w: W - 1.15, h: 0.44, fontSize: 11, color: C.text1, valign: 'middle' });
  });
  txt(s, 'AI Development Log (hechos reales)', { x: X, y: 3.2, w: W, h: 0.3, fontSize: 13, bold: true, color: 'B45309' });
  txt(
    s,
    [
      { text: 'Rechacé el plan v1: no cubría los entregables', options: { bullet: true, breakLine: true } },
      { text: 'La IA afirmó «CI en verde» sin esperar; el revisor lo detectó', options: { bullet: true, breakLine: true } },
      { text: 'Prueba con OpenAI real: el prompt no proponía acciones; se corrigió', options: { bullet: true } },
    ],
    { x: X, y: 3.5, w: W, h: 1.35, fontSize: 11, color: C.text1, paraSpaceAfter: 4, valign: 'top' },
  );
  s.addNotes(
    '[≈45 s] Así se ve el asistente. Cuando pregunto cómo se hace algo, responde con RAG sobre nuestras guías y cita las fuentes. Cuando pido datos, usa tools del servidor MCP, que llama a la API con mi propio JWT: si soy vendedor y pido el balance de prueba, la IA tampoco puede verlo. ' +
      'Y cuando pido crear algo, la IA no lo ejecuta: deja una tarjeta para que yo confirme. Queda en auditoría con el canal «ai». ' +
      'En el AI Development Log registré lo que pasó de verdad: yo rechacé el primer plan; la IA dijo una vez que la CI estaba en verde sin haber esperado y el revisor la corrigió; y al probar con OpenAI real descubrimos que el modelo pedía confirmación por texto en vez de proponer la acción, y lo corregimos en un PR.',
  );
}

// ───────────────────────── 5. Demo + cierre
pres.addSection({ title: 'Demo' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Demo' });
  txt(s, 'Demo en vivo', { x: 0.5, y: 0.4, w: 5, h: 0.65, fontSize: 34, bold: true, color: C.background1, objectName: 'Título demo' });
  const steps = [
    ['Vendedor', 'Facturar el pedido confirmado: stock y número FA-A-…'],
    ['Contador', 'Ver el asiento automático y el balance de prueba cuadrado'],
    ['Asistente', '«¿Cómo cierro el mes?» → respuesta con citas'],
    ['Asistente', '«Crea el cliente…» → tarjeta Confirmar → auditoría «ai»'],
  ];
  steps.forEach(([who, what], i) => {
    const y = 1.3 + i * 0.78;
    s.addShape(pres.shapes.OVAL, { x: 0.5, y: y + 0.06, w: 0.5, h: 0.5, fill: { color: H.accent1 }, line: { color: H.accent2, width: 1.5 }, objectName: `Paso demo ${i + 1}` });
    txt(s, String(i + 1), { x: 0.5, y: y + 0.06, w: 0.5, h: 0.5, fontSize: 16, bold: true, color: C.background1, align: 'center', valign: 'middle' });
    txt(s, who, { x: 1.2, y, w: 4.6, h: 0.3, fontSize: 12, bold: true, color: C.accent2 });
    txt(s, what, { x: 1.2, y: y + 0.28, w: 4.6, h: 0.36, fontSize: 13, color: C.background1 });
  });
  card(s, 6.2, 1.3, 3.35, 2.9, '1C3150', 'Tarjeta cierre');
  txt(s, 'Siguiente paso', { x: 6.4, y: 1.45, w: 3.0, h: 0.35, fontSize: 14, bold: true, color: C.accent3 });
  txt(
    s,
    [
      { text: 'Deuda técnica priorizada en el issue #13', options: { bullet: true, breakLine: true } },
      { text: 'SAML y facturación electrónica DGI', options: { bullet: true, breakLine: true } },
      { text: 'Tokens en cookie httpOnly', options: { bullet: true } },
    ],
    { x: 6.4, y: 1.85, w: 3.0, h: 1.4, fontSize: 12, color: C.background1, paraSpaceAfter: 6, valign: 'top' },
  );
  txt(s, 'github.com/D4v13B/MiniCuadraERP', { x: 6.4, y: 3.5, w: 3.0, h: 0.5, fontSize: 12, bold: true, color: C.accent2, valign: 'middle' });
  txt(s, '¡Gracias! ¿Preguntas?', { x: 0.5, y: 4.65, w: 5, h: 0.4, fontSize: 16, italic: true, color: C.accent2 });
  s.addNotes(
    '[≈60 s de demo] Preparación: pnpm db:reset && pnpm demo:data && pnpm ai:ingest; pnpm dev; abrir http://localhost:5173. ' +
      '1) vendedor@demo.pa / Demo123!: Ventas → Pedidos → el pedido confirmado de Clínica San Fernando → Facturar. Mostrar el número FA-A-000015 y que el stock bajó. ' +
      '2) Salir y entrar como contador@demo.pa: Libro diario → el asiento de esa factura (CxC 1.1.03, Ingresos 4.1.01, ITBMS 2.1.04, Costo 5.1.01, Inventario 1.1.05) → Reportes → Balance de prueba: cuadra. ' +
      '3) Abrir el Asistente: «¿Cómo cierro el mes?» → mostrar las fuentes. ' +
      '4) «Crea el cliente Panadería La Espiga con RUC 8-123-456» → Confirmar → Administración → Bitácora: canal ai. ' +
      'Plan B si falla la red: usar las capturas de docs/presentation/img. ' +
      'Cierre [≈5 s]: lo que sigue está en el issue #13. Gracias.',
  );
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log('ok', OUT);
})();
