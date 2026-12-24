# Implementação incremental do Estúdio Criativo
**Meta:** recursos originais e editáveis de apoio pedagógico no PlanejaTech com paridade Web/Desktop/Android.
**Base:** main b51be65ab6cbc6d9b802350db56bcd61f987e526; design.md e visual/ aprovados em 24/12. Seguir governança e manter estado oficial anterior.
- [ ] Etapa A: contratos e testes da biblioteca/geração local: validar tipos, faixa, vínculo, revisão, idempotência, persistência, migração e rejeitar campos não permitidos.
- [ ] Etapa B: galeria e editor compartilhados fiéis à referência; texto editável, seleção dos materiais, prévia, salvar, duplicar, retomar, filtros, imprimir somente revisão confirmada, opção econômica; manter guardas de saída e redução de movimento.
- [ ] Etapa C: IA contextual de texto com limites existentes; investigar capacidade documentada de arte e controles antes da integração, sem cobrança automática.
- [ ] Etapa D: rotina/portfólio/observações/relatórios e demais segmentos; preservar dados históricos e não extrapolar fatos.
- [ ] Etapa E: testes locais Web/Node, Linux/Windows e E2E Android/desktop com massa fictícia, evidência de impressão e retomada; validar integridade do toolkit e documentação; integração e downloads públicos conjuntos depois do CI aprovado.
**Limitações:** consulta consultiva, não parecer formal/produção. Cada mudança deve ser observável por E2E; nenhum dado identificável, chave real ou chamada paga nos ensaios.

## Primeira execução
- [x] Precheck design ready, doctor quick ready, capability-status current; release-preflight ainda bloqueado por estratégia histórica e gates de produção (não convertidos em aprovação).
- [x] Referências visuais aprovadas registradas com ilustrações originais geradas para o candidato, nenhum recurso externo carregado em runtime.
- [x] Testes locais de API reais: 6, inicialmente vermelhos, depois verdes; migração v16 com backup particular testado.
- [x] Build Vite; E2E navegador/desktop/Android acrescentados ao CI. Chromium local indisponível: download oficial Playwright respondeu 403 e executável Chromium do sistema ausente; não declarar E2E local.
- [ ] CI conjunto pendente, revisão sobre interface executável e distribuição.
- [ ] IA de imagens real e expansão de rotina/portfólio: etapas posteriores, não incluídas nesta entrega inicial.

CI 51688752584/51688752594: testes Web Linux e Windows passaram, Electron instalado passou criação/revisão/impressão do kit; depois o probe de navegação indevida esperava texto do relatório anterior, mas estava na tela criativa. Corrigido o cenário para abrir Meus planos, observar Aula Desktop QA antes e após a tentativa negada, manter zero requisições ao destino e uma janela. Toolkit 49 arquivos e 8 avaliações passaram, mas secret-scan bloqueou cinco PNGs acima do limite; reduzir proporcionalmente com conferência visual e novo hash, sem relaxar varredura.
