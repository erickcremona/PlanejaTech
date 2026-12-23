# Revisão preliminar e correções do desenho

Em 22/12/2026, 22h54 (Brasília), o responsável aprovou o plano original e autorizou continuidade com revisões e implementação. Às 22h55, autorizou seguir pelo caminho recomendado até E2E aprovado e integração na main. O aceite original está ligado ao plano e31be1985903379d443e41e9031915e2fbb2f0106e46cd61b3943326aee9d601. Alterações materiais propostas neste documento não constituem aceite do novo hash.

## Achados independentes documentais
- SEC-D01: especificar protocolo de sessão/CSRF/replay e expiração; SEC-D02: XSS/clickjacking e CSP; SEC-D03: idempotência e conflito; SEC-D04: caminhos, dados/QA; SEC-D05: dependências e scripts.
- ARQ-01/02/04: executor isolado UI e perfis/oráculos incompatíveis, fronteira de checkpoint exige novo tratamento; ARQ-03: registrar ownership de integração do runtime.
- DAT-01/02/03: identidade/revisão/idempotência; relações e catálogo; integridade/migrações.

As revisões foram feitas por especialistas independentes em sessão nativa sobre os hashes exatos do pacote; são opiniões documentais, não recibos do dispatcher nem prova de isolamento. O desenho v2 incorpora controles concretos e cenários; o plano v2 corrige ownership. Não foi ativado. O problema do executor é tratado em pesquisa e correção separada do IntegraTech; não remover ou reclassificar gates para liberar código.

## Evidência observada
- Prova descartável em Node 24.24.0/Linux: SQLite DatabaseSync com transação COMMIT, ROLLBACK, fechar/reabrir, FK e integrity_check passaram. Não é validação do produto, instalação Windows ou resistência física.
- Node/React/Vite: npm instalou dependências públicas fixadas de protótipo em pasta separada; build real passou. Navegador local e download oficial do navegador ficaram indisponíveis (binário ausente e CDN 403); navegador cloud recebeu 403 em terminal.local. A branch temporária de prova visual apenas com dados fictícios usa GitHub Actions; não integra à main e não prova persistência.
- Proposta estrutural conferida, sem alteração do contexto, especificação funcional, arquitetura ou mockups. Plan e design têm novos hashes e precisam aceite aplicável e fechamento dos pareceres antes de ativar.

## Hashes da v2

- Plano: a4b6a7542e37a3b3ad3779ce344e4b64cbd418727e2c4b37c843f8f65388b08e
- Desenho: a7a84464fa19cdedc154a1b553146864460cc97606cab60c4c6a31b111838c3d
- Especificação inalterada: 1005f442e550cadcb82e7333e288e539f1683c6288bee043b11f0bcee1c1cdd9
- Parecer de segurança reavaliado: aprovado apenas documentalmente para desenho v2, SEC-D01..D05 incorporados; nenhum código ou gate final avaliado.
- Parecer arquitetura/dados reavaliado: desenho ARQ-03 e DAT-01..03 reconciliados; ARQ-01/02/04 permanecem dependentes de executor real e fronteira. Guia de execução atualizado para os novos contratos, incluindo replay antes da revisão atual.

## V3: oráculos explícitos e locale

O plano v3 acrescenta os testes Playwright de cada etapa e um oráculo .a11y.spec.mjs por etapa a test_paths e ownership, bem como regressões lidas. O desenho esclarece a evidência por runner e data brasileira. O escopo funcional e as imagens aprovadas estão inalterados. Hash do plano v3: e4e4c914fc510a363749311e849badd74c61efd2ce7b809ee6a719037a4c1d10; desenho c98d3cf0c63351f7a4cbea84814b1f560212f6c282b366cf8fea5f9841b67bbd.
- CI Playwright/axe do protótipo local descartável: https://github.com/erickcremona/PlanejaTech/actions/runs/51223807266; build, dois cenários e seis capturas passaram. Refinamento de densidade e inclusão de axe para sucesso/erro: https://github.com/erickcremona/PlanejaTech/actions/runs/51224198811, passou. A inspeção das capturas mostrou datas nativas em MM/DD/AAAA mesmo com configuração locale pt-BR; acrescentar data por extenso, sem reinterpretação de ISO, e testar. Estes resultados não demonstram a persistência, nem execução formal de gate UI isolado.
- Preparados oráculos de produto em uma pasta de ensaio separada, sem código de negócio e sem ativar o loop; erros esperados de módulo ausente observados. Os oráculos precisam consolidação, associação e execução RED do produto real quando o plano revisado e o executor forem liberados.
- UX preliminar independente: direção visual favorável. P1 entrada inicial/restauração, P1 confirmação de saída não salva; P2 datas inequívocas, teclado, foco, janela estreita e zoom, estados de erro. O protótipo posterior acrescenta início vazio e retomada fictícia identificada, confirmação de descarte/cancelamento, data por extenso, e percorre formulários em 768x620. O registro UX do produto permanece bloqueado até candidato com persistência, abertura fria, reuso, erros e leitor/foco/zoom validados.
- Prova seguinte corrigiu datas por extenso, entrada inicial, confirmação de descarte e retomada em memória: https://github.com/erickcremona/PlanejaTech/actions/runs/51224703813 (4/4 cenários, zero falhas). Capturas conferidas com hash do ZIP 97f1bad78e509fe0a6e20b2df6de1d8ebd262847c7fb70d8fd1a8e3bc9fc8687.
- Executor: namespace Linux local (bwrap) demonstrou apenas fronteiras e build; no GitHub runner namespace de usuário foi negado pelo host, sem mudança de proteção. Alternativa Docker offline em runner descartável Ubuntu passou (https://github.com/erickcremona/IntegraTech/actions/runs/51224789631): entrada readonly, checkout/sentinel e socket ausentes, ambiente sem credenciais, rede externa negada, loopback funcional, build, browser e axe 1/1 da fixture pública, hashes iguais. Não constitui ainda execução formal no loop nem teste de código PlanejaTech. A ligação do backend ao contrato de validação do toolkit precisa CI e revisão.
- O aceite humano visual está agora formalmente registrado em references/approvals/ux-planejamento-guiado-inicial.json, ligado à escolha dos mockups e ao digest 94817b1c...8d633. ui-design-check retornou approved e quality_observed=false; a prova renderizada continua diagnóstica e independente da aprovação final do candidato. A aprovação do plano v3 pelo usuário foi registrada separadamente, sem ativar SDD.

## Executor e correção de regressão – 22/12/2026, 23h40 BRT

O validador formal Linux executou a fixture pública fictícia com Docker, rede externa negada, loopback, imagem por digest, Node, build, Chromium e axe; os testes de oráculos congelados e candidato, hashes, autorização da fonte e ausência dos containers passaram (https://github.com/erickcremona/IntegraTech/actions/runs/51230200836). A prova não é uma execução do produto. A revisão independente da versão combinada identificou omissão de nomes históricos de teste Node; RED reproduziu aprovação indevida, GREEN confirmou bloqueio, e o revisor reavaliou favoravelmente a correção. A integração do executor permanece condicionada ao CI do PR #23. O aceite humano v3 foi transcrito no contrato próprio, sem alteração do estado ativo nesta cópia de preparação. A ativação e o código de produto ainda não começaram.
