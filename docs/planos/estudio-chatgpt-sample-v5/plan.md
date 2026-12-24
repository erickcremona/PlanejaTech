# V5 — Implementation Plan
> Execução nativa, isolada; TDD, regressão e prova Windows voluntária.
Goal: demonstrar geração real controlada de um exemplo pedagógico pelo plano.
Architecture: controlador efêmero de uma tentativa; store de OAuth e launcher existentes; UI de prévia.
Spec: design.md
- [x] Testes RED: aprovação ausente, seleção ausente/trocada, expiração, input extra, duplicação e falha incerta; teste de integração no store.
- [x] Implementar createPlanSample em assistente-chatgpt/sample.mjs e ações prepareSample/generateSample no store; no transporte, usar apenas Responses OAuth existente. Invalidação de autorização; nenhum fallback.
- [x] Integrar configuração de autorização explícita do launcher e contexto exclusivo, habilitar UI com segmentos/tipos/temas, prévia, checkbox e resultado; E2E RED/GREEN, axe e janela 390.
- [x] Suite completa Node e Chromium, manifesto, zip com runtime verificado. Documentar limites e preservar fonte V4; sem atestação de chamadas reais nem mudança da main.
Review focus: reenvio após timeout, chamadas concorrentes, prompt injetado, conta/modelo trocados, catálogo vencido; inputs fixos, token efêmero de uma tentativa.
- Ruling: o checkpoint de fonte não é um checkout Git e não contém a fábrica/SDD ativo; alterações em cópia isolada, não em main. Preservar a evidência anterior e marcar pareceres formais pendentes.
