# Estúdio v5 — validação local de desenvolvimento (23/12/2026)
Autorização: somente candidato isolado fictício. Base anterior e registros de projeto não foram editados. Nenhuma integração do candidato de produto à main.

## Implementado
- Cadastro inicial de perfil docente obrigatório no servidor local e na interface, persistente; perfil inválido bloqueia API de negócio, sem bypass. Sessão e CSRF são controles separados. Recibo idempotente do perfil contém somente a revisão, não os dados anteriores.
- V3/v4: migração SQLite aditiva, 88 opções iniciais neutras e nenhuma escola/pessoa/turma/plano pré-carregados. Referências editáveis, inativáveis e reativáveis, IDs e origem/versão estáveis. Componentes e periodicidades aplicados à seleção real. Novos períodos rejeitam referência antiga/inativa; histórico existente permanece consultável/editável.
- Interface Estúdio, painel com dados reais do armazenamento (ou vazio), filtro de turmas, semana, aulas, rascunhos, componentes slim, preferências de conforto e reduzir animações. Fluxos de estudante, diário, notas, relatórios, agenda completa e IA permanecem fora desta entrega.
- Correção consultativa de dados: repros RED/GREEN para reutilização de rótulo, renomeação na mesma turma, inativação antes de novo período, vínculo legado personalizado, e replay de UUID com maiúsculas; nenhuma revisão formal alegada.

## Evidências
- Node local: 65 testes, 65 aprovações, incluindo regressão do produto e funções do launcher; 0 falhas.
- Build Vite: exit 0.
- Chromium 158.0.8127.0 existente no executor, Playwright 1.65.0 com caminho explícito de diagnóstico: 28 testes, 28 aprovados, 0 falhas. Quatro larguras 1333/1280/1024/390, duas densidades, 24 auditorias axe em estados de perfil/painel/cadastros/turma (mais auditorias existentes), diferença máxima de alinhamento associada à tolerância de 1px, sem violações detectadas. Não substitui leitor de tela nem executor formal.
- Download do Chromium padrão do Playwright foi bloqueado (403/CDN); usou-se o Chromium local previamente disponível, sem alterar o executor oficial. Logs da prova local preservados.
- Pacote de ensaio Windows: runtime x64 24.24.0 oficial ZIP SHA-256 97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc, EXE SHA-256 48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e. Staging: nove testes unitários adaptados apenas para pasta isolada passaram; smoke Linux com assets empacotados, perfil, catálogo e ausência de turma passou. Windows 10/11 cliente e ACL real nesta nova versão não executados; sem assinatura do pacote, sem instrução de contornar proteção. O launcher cria pasta privada nova após consentimento.
- Desvio de caminho do plano dev-only: o vínculo de periodicidades também exigiu alteração em src/modules/planejamento/store.mjs e fixtures/testes E2E auxiliares. Reavaliar write_files ao formalizar novo plano, não adulterar hash aprovado nem os oráculos anteriores.
- IntegraTech PR #34 integrado após quatro jobs CI verdes; commit 5a637142dcc40df1515a1799b465aa4735855029; preserva versões de design/aceites. CI pós-merge monitorado separadamente.
- Revisões independentes formais de arquitetura/segurança/dados/UX, atestação SDD, catálogo BNCC completo e homologação Windows permanecem pendentes. Não usar dados reais.
