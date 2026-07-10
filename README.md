# Vidrialia — Demo (IJV Agency)

Demo de venta para **Vidrialia** (ventanas y mamparas de alta gama, Lima).
Landing branded + asistente virtual (widget) capaz de **generar cotizaciones en PDF** al instante.

## Qué incluye

- **Landing** (`index.html`) — hero, las 3 líneas (Nova · Euro · PVC), cómo funciona el cotizador, contacto.
- **Widget cotizador** (`widget/agent.js`) — IIFE vanilla, chat + generación de PDF branded client-side.
  - Conecta con el agente en vivo (n8n · Gemini `gemini-2.0-flash`, ragless).
  - Detecta el bloque `[[COTIZACION]]…[[/COTIZACION]]` que emite el agente y lo convierte en PDF.
  - PDF generado con [jsPDF](https://github.com/parallax/jsPDF) vendorizado (`widget/vendor/`), sin CDN externo.
- **Política de privacidad** (`politica-privacidad.html`) — Ley N° 29733 (Perú).
- `docs/system-prompt.md` — el system prompt del agente (referencia).

## Precios

Los precios del cotizador son **referenciales** (definidos en el system prompt del agente y recalculados
de forma determinista en el widget). La cotización final se confirma con visita técnica.

## Notas técnicas

- Webhook del agente: `https://meta.ijvagency.com/webhook/vidrialia-demo-agent`.
- El total, el IGV (18%) y el área mínima de facturación (1.5 m²/paño) los calcula el widget; el agente
  solo aporta las especificaciones y el precio por m² de la tabla.

---
Powered by [IJV Agency](https://ijvagency.com/)
