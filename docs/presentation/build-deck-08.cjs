// Deck SPEC-08: Predicciones y Modo llamada. Mismo tema y layouts que build-deck.cjs.
// Uso: node docs/presentation/build-deck-08.cjs  (opcional: APPLY_THEME=/ruta/apply_theme.js)
const pptxgen = require('pptxgenjs');
const applyTheme = process.env.APPLY_THEME ? require(process.env.APPLY_THEME).applyTheme : async () => {};

const path = require('path');
const ROOT = path.resolve(__dirname, '../..') + '/';
const IMG = ROOT + 'docs/presentation/img/';
const OUT = ROOT + 'docs/presentation/CuadraERP-voz-predicciones.pptx';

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
pres.title = 'CuadraERP — Predicciones y Modo llamada (SPEC-08)';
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
    { text: { text: 'CuadraERP · SPEC-08 · Tópicos Especiales II · UTP 2026', options: { x: 0.45, y: 5.22, w: 5, h: 0.25, fontSize: 9, color: C.accent4, margin: 0 } } },
  ],
  slideNumber: { x: 9.3, y: 5.22, w: 0.3, h: 0.25, color: H.accent4, fontSize: 9 },
});

const txt = (slide, text, o) => slide.addText(text, { isTextBox: true, margin: 0, ...o });
const card = (slide, x, y, w, h, fill, name) =>
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill }, line: { color: fill, width: 0 }, objectName: name });
const badge = (slide, x, y, n, color) => {
  slide.addShape(pres.shapes.OVAL, { x, y, w: 0.34, h: 0.34, fill: { color }, line: { color }, objectName: `Número ${n}` });
  txt(slide, String(n), { x, y, w: 0.34, h: 0.34, fontSize: 13, bold: true, color: C.background1, align: 'center', valign: 'middle' });
};

// ───────────────────────── 1. Portada
pres.addSection({ title: 'Qué hay de nuevo' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Qué hay de nuevo' });
  txt(s, 'CuadraERP predice y conversa', { x: 0.5, y: 0.45, w: 5.6, h: 0.75, fontSize: 30, bold: true, color: C.background1, objectName: 'Título' });
  txt(s, 'Dos funcionalidades nuevas para operar la empresa con anticipación y por voz', { x: 0.5, y: 1.3, w: 4.7, h: 0.7, fontSize: 15, color: C.accent2, italic: true, objectName: 'Subtítulo' });
  const rows = [
    ['Predicciones', 'Ventas a 30/60/90 días con banda de confianza, quiebre de stock con cantidad a reponer y cobranza esperada'],
    ['Modo llamada', 'Conversación de voz en vivo con el asistente: GPT-Live escucha y habla, GPT-6.3 Astra consulta el ERP'],
  ];
  rows.forEach(([k, v], i) => {
    const y = 2.2 + i * 1.05;
    card(s, 0.5, y, 4.7, 0.9, '1C3150', `Tarjeta ${k}`);
    txt(s, k, { x: 0.68, y: y + 0.1, w: 1.35, h: 0.7, fontSize: 14, bold: true, color: i === 1 ? C.accent3 : C.accent2, valign: 'middle' });
    txt(s, v, { x: 2.05, y: y + 0.08, w: 3.0, h: 0.74, fontSize: 11.5, color: C.background1, valign: 'middle' });
  });
  const ih = 3.6, iw = (ih * 746) / 895;
  s.addImage({ path: IMG + 'llamada.png', x: 6.35, y: 0.5, w: iw, h: ih, rounding: false, objectName: 'Captura llamada', altText: 'Panel del asistente en llamada: orbe, cronómetro, botones Silenciar y Colgar y transcripción en vivo' });
  const stats = [['3', 'predicciones'], ['3', 'tools nuevas'], ['10 min', 'máx. por llamada']];
  stats.forEach(([n, l], i) => {
    const x = 5.6 + i * 1.35;
    txt(s, n, { x, y: 4.3, w: 1.3, h: 0.5, fontSize: 24, bold: true, color: C.accent2 });
    txt(s, l, { x, y: 4.8, w: 1.3, h: 0.28, fontSize: 10.5, color: C.background2 });
  });
  txt(s, 'David · Tópicos Especiales II · UTP — FISC · 2026 · Issue #27', { x: 0.5, y: 5.1, w: 5, h: 0.3, fontSize: 10, color: C.accent4 });
  s.addNotes(
    '[≈30 s] Sobre la base de CuadraERP agregamos dos funcionalidades. La primera, Predicciones: el ERP ya no solo cuenta lo que pasó, también estima lo que viene en ventas, inventario y cobranza. ' +
      'La segunda, el Modo llamada: en lugar de escribir, el usuario llama al asistente y conversa con él por voz, en vivo. ' +
      'Las dos se especificaron en la SPEC-08 y se siguen en el issue 27.',
  );
}

// ───────────────────────── 2. Predicciones
pres.addSection({ title: 'Predicciones' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Predicciones' });
  s.addText('Predicciones: ventas, stock y cobranza', { placeholder: 'title' });
  const iw = 4.75, ih = (iw * 1160) / 1408;
  card(s, 0.45, 1.0, iw + 0.16, ih + 0.16, 'F1F5F9', 'Marco captura');
  s.addImage({ path: IMG + 'predicciones.png', x: 0.53, y: 1.08, w: iw, h: ih, objectName: 'Captura Predicciones', altText: 'Página Predicciones: proyección a 30 días de USD 41,251.87 con banda de 80 % entre 17,593.53 y 66,436.52' });
  const X = 5.95, W = 3.6;
  const items = [
    ['Ventas', 'USD 41 252', 'próximos 30 días · banda 80 %: 17 594 – 66 436', C.accent1],
    ['Stock', 'MON-024: 5,4 días', 'crítico · reponer 32 unidades', C.accent6],
    ['Cobranza', 'USD 9 471', 'cobro esperado esta semana (estimado)', C.accent3],
  ];
  items.forEach(([k, big, small, color], i) => {
    const y = 1.0 + i * 1.08;
    card(s, X, y, W, 0.95, 'F0FDFA', `Tarjeta ${k}`);
    txt(s, k.toUpperCase(), { x: X + 0.18, y: y + 0.1, w: W - 0.3, h: 0.22, fontSize: 10, bold: true, color: C.accent4 });
    txt(s, big, { x: X + 0.18, y: y + 0.3, w: W - 0.3, h: 0.36, fontSize: 19, bold: true, color });
    txt(s, small, { x: X + 0.18, y: y + 0.66, w: W - 0.3, h: 0.24, fontSize: 10.5, color: C.text1 });
  });
  txt(s, 'Método: tendencia lineal + estacionalidad por día de semana sobre 180 días de historia. Sin caja negra: los mismos números en la página, el dashboard y el asistente.', {
    x: X, y: 4.3, w: W, h: 0.8, fontSize: 10.5, italic: true, color: C.accent4, valign: 'top',
  });
  s.addNotes(
    '[≈50 s] Esta es la página Reportes, Predicciones, con datos de la empresa demo. ' +
      'Ventas: proyectamos 41 mil 252 dólares para los próximos 30 días, con una banda de confianza del 80 % entre 17 y 66 mil. La línea punteada es la proyección y la zona verde, la banda. ' +
      'Stock: el monitor de 24 pulgadas se agota en unos cinco días y el sistema sugiere reponer 32 unidades, considerando 14 días de entrega y 7 de seguridad. ' +
      'Cobranza: esperamos cobrar unos 9 471 dólares esta semana; lo marcamos como estimado porque el MVP aún no registra pagos. ' +
      'El método es deliberadamente simple y explicable: regresión lineal más factores por día de la semana. Cada empresa solo ve sus datos gracias a RLS, y el asistente usa estas mismas cifras mediante tres tools nuevas.',
  );
}

// ───────────────────────── 3. Modo llamada: arquitectura
pres.addSection({ title: 'Modo llamada' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Modo llamada' });
  s.addText('Modo llamada: GPT-Live habla, Astra piensa', { placeholder: 'title' });
  const nodes = [
    ['Navegador', 'micrófono + WebRTC', 'F0FDFA', H.accent2],
    ['ai-orchestrator', 'crea la sesión · la API key nunca sale del servidor', 'F0FDFA', H.accent2],
    ['GPT-Live', 'gpt-live-1.1 · voz en vivo, interrupciones', 'FEF3C7', H.accent3],
    ['GPT-6.3 Astra', 'delegación · decide qué consultar', 'FEF3C7', H.accent3],
    ['Tools del ERP', 'misma política del chat · MCP → bussiness-api', 'F0FDFA', H.accent2],
  ];
  const X = 0.45, W = 5.4, h = 0.62, gap = 0.2;
  nodes.forEach(([k, v, fill, line], i) => {
    const y = 1.0 + i * (h + gap);
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: X, y, w: W, h, rectRadius: 0.08, fill: { color: fill }, line: { color: line, width: 1.25 }, objectName: `Caja ${k}` });
    badge(s, X + 0.14, y + 0.14, i + 1, line);
    txt(s, k, { x: X + 0.62, y, w: 1.65, h, fontSize: 13, bold: true, color: C.text1, valign: 'middle' });
    txt(s, v, { x: X + 2.3, y, w: W - 2.42, h, fontSize: 10.5, color: C.text1, valign: 'middle' });
    if (i < nodes.length - 1) {
      s.addShape(pres.shapes.DOWN_ARROW, { x: X + 0.22, y: y + h + 0.02, w: 0.18, h: gap - 0.04, fill: { color: H.accent4 }, line: { color: H.accent4 }, objectName: `Flecha ${i + 1}` });
    }
  });
  const ih = 3.95, iw = (ih * 746) / 895;
  card(s, 6.2, 0.92, iw + 0.16, ih + 0.16, 'F1F5F9', 'Marco captura llamada');
  s.addImage({ path: IMG + 'llamada.png', x: 6.28, y: 1.0, w: iw, h: ih, objectName: 'Captura llamada', altText: 'Llamada real: el usuario pide las predicciones del próximo mes y el asistente responde por voz' });
  s.addNotes(
    '[≈50 s] ¿Cómo funciona una llamada? Uno: el navegador abre el micrófono y una conexión WebRTC. Dos: nuestro orquestador crea la sesión con OpenAI; la API key nunca llega al navegador. ' +
      'Tres: GPT-Live es el modelo que escucha y habla en tiempo real. Pedimos usar GPT-6.3 Astra, pero Astra solo produce texto y no soporta voz en vivo, así que lo usamos como cerebro: ' +
      'cuatro, GPT-Live le delega el razonamiento y Astra decide qué consultar. Cinco: cada consulta pasa por el mismo control de permisos que el chat de texto. ' +
      'A la derecha, una llamada real: le pedí las predicciones del próximo mes, respondió por voz y Astra invocó la herramienta de predicción, con la transcripción en pantalla.',
  );
}

// ───────────────────────── 4. Seguridad y lo aprendido con la API real
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Modo llamada' });
  s.addText('Seguro por diseño y probado con la API real', { placeholder: 'title' });
  const colW = 4.4;
  txt(s, 'Guardarraíles', { x: 0.45, y: 0.98, w: colW, h: 0.3, fontSize: 14, bold: true, color: C.accent1 });
  const rails = [
    'Por voz nunca se escribe: crear un pedido queda como tarjeta para confirmar en pantalla',
    'El modelo solo ve las tools que permite el rol del usuario',
    'API key solo en el servidor; llamada limitada a 10 minutos',
    'Cada empresa ve solo sus datos (RLS en PostgreSQL)',
  ];
  rails.forEach((r, i) => {
    const y = 1.38 + i * 0.86;
    card(s, 0.45, y, colW, 0.74, 'F0FDFA', `Guardarraíl ${i + 1}`);
    badge(s, 0.6, y + 0.2, i + 1, H.accent1);
    txt(s, r, { x: 1.08, y: y + 0.05, w: colW - 0.75, h: 0.64, fontSize: 11.5, color: C.text1, valign: 'middle' });
  });
  const X2 = 5.15;
  txt(s, 'Lo que descubrimos al probar', { x: X2, y: 0.98, w: colW, h: 0.3, fontSize: 14, bold: true, color: C.accent3 });
  const finds = [
    ['Astra no admite tools en Chat Completions', '400 en todos los GPT-6 → el chat pasó a la Responses API'],
    ['La sesión de voz no valida el modelo delegado', 'aceptó un nombre inventado → se confirmó con una llamada real'],
    ['Tools estrictas por defecto', 'el modelo inventaba un ID de producto → strict: false'],
  ];
  finds.forEach(([k, v], i) => {
    const y = 1.38 + i * 1.15;
    card(s, X2, y, colW, 1.02, 'FEF3C7', `Hallazgo ${i + 1}`);
    txt(s, k, { x: X2 + 0.18, y: y + 0.1, w: colW - 0.3, h: 0.36, fontSize: 12, bold: true, color: C.text1 });
    txt(s, v, { x: X2 + 0.18, y: y + 0.48, w: colW - 0.3, h: 0.44, fontSize: 11, color: C.text1 });
  });
  s.addNotes(
    '[≈45 s] La voz no relaja la seguridad. Por voz nunca se escribe en el ERP: si pido crear un pedido, aparece una tarjeta y tengo que confirmarla en pantalla. El modelo solo conoce las herramientas que mi rol permite, la clave de OpenAI vive en el servidor y la llamada se corta a los 10 minutos. ' +
      'A la derecha, lo que aprendimos probando contra la API real y no en la documentación: Astra rechaza herramientas en Chat Completions, así que migramos el chat a la Responses API; ' +
      'la sesión de voz acepta cualquier nombre de modelo delegado, por eso lo confirmamos con una llamada real; y en la primera llamada el modelo inventaba un ID de producto porque las tools eran estrictas por defecto. Los tres quedaron resueltos o verificados y documentados.',
  );
}

// ───────────────────────── 5. Demo y estado
pres.addSection({ title: 'Demo y estado' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Demo y estado' });
  txt(s, 'Demo en vivo', { x: 0.5, y: 0.4, w: 4.5, h: 0.6, fontSize: 30, bold: true, color: C.background1, objectName: 'Título' });
  const steps = [
    'Reportes › Predicciones: ventas con banda, stock crítico y cobranza',
    'Asistente por texto: «¿qué productos se me van a agotar?»',
    'Botón Llamar: «¿cuánto voy a vender el próximo mes?»',
    'Por voz: «crea un pedido…» → tarjeta de confirmación',
  ];
  steps.forEach((t, i) => {
    const y = 1.2 + i * 0.85;
    card(s, 0.5, y, 4.6, 0.7, '1C3150', `Paso ${i + 1}`);
    badge(s, 0.66, y + 0.18, i + 1, H.accent2);
    txt(s, t, { x: 1.15, y: y + 0.05, w: 3.85, h: 0.6, fontSize: 12, color: C.background1, valign: 'middle' });
  });
  txt(s, 'Estado', { x: 5.6, y: 0.4, w: 3.9, h: 0.6, fontSize: 30, bold: true, color: C.background1 });
  const status = [
    ['Hecho', 'Spec SPEC-08, backend, frontend y 142 pruebas unitarias en verde · rama qa corriendo', C.accent2],
    ['Validado', 'Llamada real: voz, transcripción y tool invocada por Astra; chat de texto con Astra', C.accent2],
    ['Pendiente', 'Pruebas de integración con BD, revisión de PR y merge para la entrega del 16-dic', C.accent3],
  ];
  status.forEach(([k, v, color], i) => {
    const y = 1.2 + i * 1.13;
    card(s, 5.6, y, 3.9, 0.98, '1C3150', `Estado ${k}`);
    txt(s, k, { x: 5.78, y: y + 0.1, w: 3.6, h: 0.28, fontSize: 13, bold: true, color });
    txt(s, v, { x: 5.78, y: y + 0.4, w: 3.6, h: 0.52, fontSize: 11, color: C.background1 });
  });
  txt(s, 'Gracias · github.com/D4v13B/MiniCuadraERP · issue #27', { x: 0.5, y: 5.1, w: 6, h: 0.3, fontSize: 10, color: C.accent4 });
  s.addNotes(
    '[≈45 s de demo] Preparación: rama qa, pnpm db:reset && pnpm demo:data && pnpm ai:ingest; pnpm dev; entrar como admin@demo.pa / Demo123!. ' +
      '1) Reportes, Predicciones: mostrar la banda, la pestaña Stock con el monitor crítico y Cobranza. 2) Asistente por texto: «¿qué productos se me van a agotar?». ' +
      '3) Botón Llamar y preguntar por voz las ventas del próximo mes. 4) Pedir por voz crear un pedido y mostrar que aparece la tarjeta de confirmación. ' +
      'Estado: el código está completo y probado con pruebas unitarias; la llamada real funciona. Falta correr las pruebas de integración con base de datos, la revisión del PR y el merge antes de la entrega del 16 de diciembre. Gracias.',
  );
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log('ok', OUT);
})();
