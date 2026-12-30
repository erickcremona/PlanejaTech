# Retomada 29/12/2026 — matriz de evidências

Escopo de transferência: Estúdio Criativo, LGPD, Bússola da Aprendizagem e qualificação do executor/dispatcher IntegraTech. Esta matriz descreve somente observações desta retomada; não substitui aceites nem altera gates.

## Bases e preservação

- PlanejaTech base pública observada: `f49de17018570a6c99e8df5f32c069424724cde0`.
- IntegraTech base pública observada: `c1b89c2f054292326973fd395c1da2d4e7c81876`; transferência técnica: `d25f6e6e24b28b646c30291537fbf70f6c78fed1`.
- Branches PlanejaTech transferidas: Estúdio/LGPD `775911fc0e743004abb33d5d640e7554e7d35321`; Bússola `52241c9189c872cbbdd0ef04f0032540bac58487`.
- Candidato local descartável criado a partir da base PlanejaTech; nenhum branch de transferência foi integrado. 225 blobs Estúdio/LGPD e 69 arquivos novos Bússola conferidos por SHA-256 antes de extração. Patch de quatro arquivos compartilhados Bússola permanece sem aplicação automática.
- Complemento privado contém apenas código/fixtures sintéticos e manifesto. Manifesto preservado em `references/private-support-observed-sha256.txt`; os bins ausentes do handoff público continuam ausentes desta candidata. Nenhum dado real, chave ou serviço pago foi usado.

## Resultado por frente

| Frente | Estado observado | Evidência necessária para fechar |
|---|---|---|
| Estúdio | Parcial; transferência seleciona 225 arquivos de candidato de laboratório com 1.046 inventariados. | Reconciliar sobre a árvore raiz, resolver testes de exportação/reabertura e vídeo/áudio em leitor real nas três interfaces; preservar RED/NOT RUN. |
| LGPD | Parcial; módulos e testes incluem migração/transição de privacidade, mas os bins/receipts privados e pareceres não integram este checkout. | Fixture SQLite exata, revisão OWASP atual, UX/acessibilidade nativa, direitos durante pendência e contato/aceite do controlador. Sem alegação de conformidade. |
| Bússola | 69 arquivos novos verificados; wiring compartilhado não reconciliado. Rotas/fixtures existentes continuam laboratoriais. | Fontes curriculares/legais oficiais com recibos e vínculo, plano/aceite SDD N4, owner global de migração, autoridade backend durável, QA E2E e reviews independentes. |
| Executor/dispatcher | Toolkit IntegraTech doctor pronto; pesquisa OFF não aplicada. PR #77 permanece fluxo prioritário conforme handoff. | Recuperar o branch do próprio PR, reconciliar com main, testar prova real autorizada, revisar isolamento/identidade/evidência e obter CI/reviews verdes. Não chamar modelo nem laboratório OFF. |

## QA e distribuição

Nenhum teste de produto foi repetido. O diagnóstico `coherence-run` invocou `npm` por shim PowerShell e retornou ENOENT/sem output; `npm.cmd` funcionou para comandos de inspeção do toolkit. O precheck SDD PlanejaTech está pronto, mas `sdd-status` não tem checkpoint local e a tarefa `guiado-turma-base` permanece pronta, não concluída. Release-preflight está bloqueado. Não há instaladores/compilados aprovados Web/Windows/APK nesta retomada; gates de validação nativa, assinatura, segurança e CI precisam ser concluídos primeiro.

## Não alterar automaticamente

- Não integrar branches de transferência.
- Não copiar fixtures privadas por cima dos caminhos de produto; bytes históricos precisam ser colocados em localização de laboratório descartável e conferidos por hash antes de qualquer teste aprovado.
- Não tratar resultados históricos narrados nos handoffs como execuções atuais.
- Não abrir/mesclar PR sem candidato reconciliado, pareceres aplicáveis e CI verde.

## Evidência adicional da retomada em 29/12/2026

- `capability-status` confirmou recomendações atuais para o hash de contexto registrado; `doctor --quick` retornou `ready`. O SDD oficial continua `in_progress`, sem fases concluídas, e oferece somente `guiado-turma-base` como tarefa pronta. Não há checkpoint local para o Estúdio.
- O plano privado B5 está aprovado para EC03–EC07 somente após o checkpoint B4 EC02 `sdd-31b3ef64718d-7082b645425af0dd22e3` e seu digest `f70edd6a…ea6a42a`. Busca local nos workspaces e no complemento encontrou a proposta e referências, mas não o recibo/estado oficial verificável do checkpoint. B5 não foi ativado nem executado.
- Os bytes SQLite/PNG/WAV do complemento privado foram recuperados sem regeneração e copiados para `tests/fixtures/c01-migration/` e `tests/fixtures/ec05-profile-r3/` no candidato isolado. Eles permanecem não rastreados e fictícios. Esse uso corrige a ausência de fixtures, sem comprovar a suíte.
- `npm ci --ignore-scripts --no-audit --no-fund` e `npm run build` do frontend concluíram; o bundle passou com aviso de chunk JavaScript de 695,49 kB. Isso comprova somente compilação Web local do candidato, sem QA de navegador, privacidade ou homologação.
- A suíte do produto iniciada em Node v24.14.0 encontrou falhas generalizadas em testes que abrem SQLite. Uma execução focada observou `storage_error` em `openDatabase`; a verificação de ACL do Windows recusa diretórios temporários que concedem acesso a identidades fora do conjunto confiável. Não houve alteração de ACL. A execução ampla foi interrompida após confirmar esse bloqueio comum; não há resultado global PASS.
- Nesta sessão, `java`, `gradle`, `adb` e `ISCC` não estavam disponíveis no PATH; `android/gradlew` não existe. Não foram produzidos instalador Windows nem APK. Não foi obtido pacote Web de homologação porque a revisão de segurança, QA aplicável e receipts vinculados ao mesmo candidato ainda estão pendentes.
- IntegraTech PR #77 permanece aberto como draft, sem reviews formais e com base `cb965649d5266a99f9491b6642b72471e6ed1ec9`. O head `c6c83663a8f840fb2270e10586c3046d01844b0a` tem oito checks concluídos com sucesso, mas os próprios metadados declaram a prova real de dispatcher pendente; o PR não está qualificado nem integrável. Não foi feita chamada real de modelo.

Roteiro para homologação privada preparado em `docs/validacao/roteiro-homologacao-privada-20261229.md`. Ele aplica somente a pacotes com origem, assinatura/identidade e receipts técnicos validados; não transforma esta compilação Web em pacote apto nem autoriza produção.

## Atualização da retomada autorizada — 29/12/2026

- O responsável autorizou abrir novo ciclo formal para substituir o checkpoint B4 indisponível. Essa autorização não converte os dados históricos B4/B5 em aprovações ou checkpoints novos. `product-status` ainda reporta `resume.status=no_local_history`, zero checkpoints verificados e apenas a tarefa Planejamento Guiado pronta. A ativação formal do ciclo de produto requer um plano SDD v2 válido e aceite vinculado ao novo hash; os registros recuperados do Estúdio não foram alterados.
- Foi criado o diretório exclusivo `D:\workspace\qa-planejatech-20261229-7f4b` sem modificar diretórios existentes. ACL protegida, sem herança; somente a conta atual, SYSTEM e Administradores têm FullControl. Os testes direcionados executados após a preparação usaram esse diretório por `TEMP`/`TMP`/`TMPDIR`. O verificador de ACL do produto retornou `product_acl_check=true`.
- Após essa correção de ambiente, `tests/agenda-materiais.test.mjs` passou 4/4 e `tests/ec05-audio-bearing-pptx-lab.test.mjs` passou 6/6. São resultados focados; não representam a suíte completa nem a conclusão do Estúdio/LGPD.
- O teste de laboratório da Bússola continua sem integração no runtime de aplicação: a chamada observada a `/api/bussola/evidence` retornou 404. Não aplicar o patch compartilhado que ativa navegação de produto; falta reconciliar as rotas sob fixture test-only e concluir a validação funcional com as flags de laboratório desligadas no runtime normal.
- IntegraTech PR #77 foi mesclado localmente em worktree isolado `D:\workspace\candidate-integratech-pr77-20261229`; conflito do baseline resolvido via gerador oficial sobre 384 arquivos canônicos; `toolkit validate` PASS (16 papéis) e `git diff --check` PASS. A verificação integral ficou suspensa no primeiro dos 63 testes (`adoption.test.mjs`), sem resultado após mais de dois minutos. Não há CI do merge result, review independente nem prova real de dispatcher; nenhum commit foi enviado nem PR integrado remotamente.
- O feedback sanitizado foi revisado e o ajuste generalizável de handoff está em worktree IntegraTech separado. O check estrutural passou; a verificação integral do modelo permanece não verificada pelo bloqueio acima. Não executar o dispatcher: ainda não há evidência verificável de política efetiva sem custo adicional.
- `frontend` compilou com sucesso (`npm run build` via processo Node) e o artefato continua apenas `frontend/dist`, não um pacote de homologação aprovado. A compilação das versões Windows e Android não foi possível: faltam Inno Setup, JDK/Java, Android SDK/ADB e Gradle/Wrapper. Nenhum desses componentes foi instalado; o passo zero do projeto exige autorização específica de instalação e uso de fontes oficiais.
- A revisão de segurança independente, auditoria UX aplicável, testes multiplataforma, build Windows/Android, recibos de build e homologação em máquina real permanecem pendentes. Não publicar, não distribuir e não tratar como release de produção.
- Após autorização do responsável, a etapa zero preparou toolchain de usuário sob `D:\workspace\qa-planejatech-20261229-7f4b\toolchain`, sem PATH global. Node 24.24.0, Temurin JDK 17.0.21.1+2, Android command-line tools `15859902` e Gradle 8.11.1 foram baixados de canais oficiais e verificados por SHA-256. Android SDK API 35, build-tools 35.0.0, platform-tools 37.0.3, NDK 27.2.12479018 e CMake 3.22.1 foram instalados nessa raiz; `java`, `javac`, `adb`, `aapt` e `apksigner` respondem nas versões esperadas.
- `sdkmanager --licenses` apresentou oito contratos disponíveis. Foi aceita somente a licença `android-sdk-license` solicitada pelo responsável. Foram recusados Google TV, Android XR, arm-dbt, SDK preview, GDK, microXR e MIPS; nenhum desses componentes foi instalado. O primeiro pacote Android solicitado não apresentou termo adicional durante a instalação.
- O WinGet confirmou Inno Setup 6 como ferramenta com licença comercial paga pelo próprio fornecedor. Como não há autorização de compra nem base para classificar o uso do produto como não comercial, não foi instalado. O workflow Windows portátil existente gera ZIP sem Inno Setup e usa Node 24.24.0 oficial com SHA fixado; o fluxo é elegível para seguir após os gates do produto.
- Os testes amplos do produto seguem em execução para fechar o relatório. As falhas já observadas concentram-se nos testes Bússola (rotas ausentes/invariantes de vínculo). A compilação Android e o pacote Windows portátil ainda não foram iniciados; a licença Android adicional não foi aceita sem revisão.
# Continuação de retomada — gates por época

## Estúdio/LGPD

Os documentos privados preservados em `handoff-extracted/studio-private/app/docs/planos/` identificam planos diferentes, com hashes e autorizações diferentes:

- **B4** (`estudio-criativo-2-plan-b`): plano `3bf8c2be…368ff24`, aprovado em 25/12; aceite limita correções/testes a ownership e rotas específicas. `proposta-b5.md` registra checkpoint EC02 B4 como concluído em outra execução e lista o run/checkpoint, mas esta pasta limpa não contém recibo/estado verificável correspondente.
- **B5** (`estudio-criativo-2-plan-b5`): plano `91fc7d3e…348b9041`, aprovado para EC03–EC07 após EC02 B4. Esta autorização não substitui a verificação do predecessor.
- **B6** (`estudio-criativo-2-plan-b6`): plano `851ffd60…a1b77f63`, aprovado somente para a correção estrutural isolada de uma linha de teste. A própria proposta B6 diz que não se deve ativar sem a nova época formal; não autoriza as tarefas de produto EC03–EC07.

Na abertura desta matriz, EC03–EC07 estava bloqueado até recuperação de B4. A autorização direta do responsável em 29/12 substitui essa condição por um ciclo formal novo, sem concluir retroativamente B4. Os registros privados foram preservados sem copiar para `references/` oficial e sem substituir o estado SDD. Os bins privados têm hashes conferidos e permanecem em suporte descartável; o novo plano e aceite precisam ser registrados antes da ativação do ciclo.

## Bússola

O handoff contém propostas, 69 arquivos de laboratório e patch de wiring; não contém plano/aceite formal ou recibos públicos curriculares. Os protótipos foram preservados; a tentativa atual observou 404 em rota de laboratório ainda não reconciliada no runtime. Manter UI/rotas de laboratório desligadas em runtime normal e reconciliar após plano SDD N4, consulta oficial e owner de migração. Os testes históricos 112/112 Node + 16/16 browser são anotações de outro candidato, não execução desta árvore.

## IntegraTech

A única transferência estabelece PR #77 como prioridade; mantenha branch existente, compare com main e faça fluxo normal. A prova real de dispatcher permanece pendente. `public-observation-off/` e `p1-off/` são código-texto de laboratório, não patch. Não executar chamadas reais, live eval ou tentativa de KVM/runner sem autorização específica e evidência de mudança ambiental.

## Atualização verificável — 30/12/2026

- O responsável confirmou conexão Wi-Fi sem tarifa adicional para downloads de até cerca de 2 GB e aceitou a licença Android necessária. As instalações de ferramenta permaneceram em diretório isolado de usuário; somente o termo solicitado para o SDK instalado foi aceito.
- O manifesto local `D:\workspace\qa-planejatech-20261229-7f4b\candidate-build-inputs-manifest.json` identifica o conteúdo de entrada como `4343120f10672edca036fd9aee367049bdbe1b4f` (prefixo SHA-256), com commit-base `f49de17018570a6c99e8df5f32c069424724cde0`. Como o candidato tem alterações não commitadas, esse identificador de conteúdo não é um commit Git nem aprovação de revisão.
- Android: `gradle -p android --offline --no-daemon assembleDebug` passou usando Gradle 8.11.1, JDK 17, SDK API 35, build-tools 35.0.0, NDK 27.2.12479018 e CMake 3.22.1. APK debug universal gerado para `arm64-v8a` e `x86_64`, package `br.com.planejatech.homologacao.atualizavel.qa`, versionCode 100042, minSdk 26, targetSdk 35. `apksigner verify` passou em esquema v2. SHA-256: `2257051402ca7f9b2fc31aa295b4182446b6ff6f0ef6cfc3d5ac224635812c41`. Instalação e E2E em aparelho físico ainda não ocorreram; não serve para publicação.
- Web/Windows: ZIP portátil recompilado do candidato e manifesto de pacote validado com 109 itens. Hash do ZIP: `3dd1898a51459e54c4d2b8af72e7a8698c83cfe8bddfa4d5cfd5d372d3346d0a`. O smoke do ZIP recém-extraído passou nesta máquina Windows: runtime v24.24.0, três segmentos e retomada passaram, browser registrou zero requisições externas e base fictícia tinha 565248 bytes. Homologação em outro Windows, usuário padrão, duplo clique do browser padrão, upgrade e rollback continuam não executados. O ZIP reúne interface Web e host Windows portátil; não há um artefato Web standalone validado nesta sessão.
- Pacotes e roteiro foram gravados sob `D:\workspace\qa-planejatech-20261229-7f4b\homologacao-privada\4343120f1067\`: `web-windows\PlanejaTech-Homologacao-Portatil-x64.zip`, `android\PlanejaTech-Homologacao-universal-debug.apk` e `ROTEIRO-HOMOLOGACAO.md`. O diretório de QA mantém ACL protegida já verificada.
- Revisão/fechamento do produto continuam bloqueados: os 25 testes CER01 da Bússola observados anteriormente falharam em 404 porque as rotas não existem no runtime; os fontes externos de fixture e app legado ainda não foram localizados. A suíte ampla de privacidade havia registrado 95 pass, 27 fail e 4 skip; os grupos direcionados após correções passaram, sem transformar o total em verde. Parecer independente de segurança está `BLOCKED`, sem achado confirmado e sem prova de política efetiva/dispatcher. PR #77 ainda não tem CI remoto nem revisão independente para integração. Nenhum branch de transferência foi integrado.
- O ciclo SDD oficial permanece sem novo aceite vinculado a hash de plano; gates de UX, segurança e CI/PR aplicáveis não estão concluídos. Os compilados são para homologação particular com dados fictícios e não equivalem a conclusão do Estúdio/LGPD/Bússola, qualificação do dispatcher, integração dos PRs ou aprovação de produção.

