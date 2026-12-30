# Transferência para Dot — PlanejaTech — 30/12/2026

## Estado Git e continuidade

A branch de transferência parte da main PlanejaTech no commit f49de17018570a6c99e8df5f32c069424724cde0. É o candidato isolado da retomada, sem merge direto dos branches de transferência de 29/12. Preservar também transferencia-codex-20261229-estudio-lgpd (commit 775911fc0e743004abb33d5d640e7554e7d35321) e transferencia-codex-20261229-bussola (commit 52241c9189c872cbbdd0ef04f0032540bac58487).

O manifesto candidate-build-inputs-20261230.json lista caminho e SHA-256 das entradas dos compilados. Identidade de conteúdo: 4343120f10672edca036fd9aee367049bdbe1b4f. Esse identificador não é commit Git nem aprovação. baseCommit do manifesto preserva a relação com a base sem afirmar que ela representa alterações locais.

## Estúdio

- Estado: candidato preservado; ainda faltam conclusão SDD, revisão UX, revisão independente e QA nativo.
- Passaram em execução observada: agenda-materiais.test.mjs 4/4; ec05-audio-bearing-pptx-lab.test.mjs 6/6; verificações críticas seriais 14/14; launcher.test.mjs 4/4. Build Android e smoke Windows do pacote são evidências técnicas, não aceite de produto.
- Pendências: fluxo completo nas três interfaces, revisão UX, reprodução/exportação real, instalação Android física e homologação em Windows de destino. Não contar ensaios de protótipo/laboratório como aceites de produto.

## LGPD

- Estado: correções generalizáveis de fixture, transição, termos, reabertura e preservação aplicadas; gate independente de segurança permanece BLOCKED.
- Suíte ampla registrada: 126 testes, 95 pass, 27 fail, 4 skip. Sem resultado global verde.
- Grupos focados após correções: pacote/restart 7/7; termos selecionados 2/2; transições de schema 3/3; reconciliação v25 1/1; preservação/histórico 11/11; durabilidade 3 pass/2 skip Linux-only; restart-contract 5/5. Esses grupos não apagam as falhas da suíte ampla.
- Falta prova de política efetiva do dispatcher e parecer independente vinculado ao mesmo candidato. Não declarar conformidade legal ou gate de segurança aprovado.

## Bússola

- Estado: protótipos e testes preservados, não conectados ao runtime do produto.
- Três grupos CER01 executados serialmente totalizaram 25 falhas; o runtime respondeu 404 para as rotas /api/bussola/* ausentes. Ajustar expectativas de versão de schema não resolveu o 404.
- Fontes externos de fixture e app legado não foram recuperados. Próximo: plano SDD/aceite pelo hash, consulta ao especialista e dono de migração, reconciliação de rotas test-only com guardas fechadas no runtime normal, recuperação ou declaração formal dos fixtures faltantes e execução única no candidato conciliado. Não ativar UI de laboratório no produto.

## Ferramentas instaladas na etapa zero

Instalação por usuário em D:\workspace\qa-planejatech-20261229-7f4b\toolchain, sem alteração do PATH global: Node 24.24.0; Temurin JDK 17.0.21.1+2; Android command-line tools 15859902; SDK API 35; build-tools 35.0.0; platform-tools 37.0.3; NDK 27.2.12479018; CMake 3.22.1; Gradle 8.11.1. O usuário confirmou Wi-Fi sem tarifa adicional e aceitou android-sdk-license; sete termos irrelevantes apresentados foram recusados. Runtime Android nodejs-mobile oficial, ZIP SHA-256 8d563b4b51c3308a5ae97553294c890725b0bd71d7a2d24a2ba77d74115dbbc7. Inno Setup não foi instalado por ser comercial e não haver autorização de compra.

## Compilados privados e proveniência

Pacotes em diretório local protegido D:\workspace\qa-planejatech-20261229-7f4b\homologacao-privada\4343120f1067. Manifests locais registram hashes e identidades. Os binários não entram no branch público.

- Web/Windows portátil x64: PlanejaTech-Homologacao-Portatil-x64.zip; SHA-256 3dd1898a51459e54c4d2b8af72e7a8698c83cfe8bddfa4d5cfd5d372d3346d0a. Manifesto verificou 109 entradas. Smoke da cópia recém-extraída neste Windows passou: Node v24.24.0, jornadas fundamental/infantil/médio e retomada, 0 requisições externas no browser, DB fictício de 565248 bytes. Outro Windows, Windows 10/11, usuário padrão, browser padrão, upgrade, rollback e aceite humano não executados.
- Android APK universal debug: package br.com.planejatech.homologacao.atualizavel.qa; versionCode 100042/versionName 6.5.100042; min SDK 26/target 35; ABIs arm64-v8a e x86_64; SHA-256 2257051402ca7f9b2fc31aa295b4182446b6ff6f0ef6cfc3d5ac224635812c41. apksigner verify passou em v2. Instalação e E2E em aparelho real pendentes. O complemento não contém keystore de release.

### Comando reproduzível de Android

    $qa = 'D:\workspace\qa-planejatech-20261229-7f4b'
    $env:JAVA_HOME = Join-Path $qa 'toolchain\jdk-archive\jdk-17.0.21.1+2'
    $env:ANDROID_HOME = Join-Path $qa 'toolchain\android-sdk'
    $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
    $env:GRADLE_USER_HOME = Join-Path $qa 'toolchain\gradle-home'
    $env:Path = "$env:JAVA_HOME\bin;$(Join-Path $qa 'toolchain\gradle-archive\gradle-8.11.1\bin');$(Join-Path $env:ANDROID_HOME 'platform-tools');$env:Path"
    $env:PLANEJA_VERSION_CODE = '100042'
    $env:GITHUB_SHA = '4343120f10672edca036fd9aee367049bdbe1b4f'
    & (Join-Path $qa 'toolchain\gradle-archive\gradle-8.11.1\bin\gradle.bat') -p android --offline --no-daemon assembleDebug
    Get-FileHash android\app\build\outputs\apk\debug\app-debug.apk -Algorithm SHA256
    & (Join-Path $env:ANDROID_HOME 'build-tools\35.0.0\apksigner.bat') verify --verbose --print-certs android\app\build\outputs\apk\debug\app-debug.apk

### Web/Windows portátil

A workflow versionada .github/workflows/windows-portatil.yml é o fluxo oficial completo: fixa Node oficial por SHA-256, prepara assets, valida o pacote, gera manifesto e extrai/testa o ZIP. Para reconstrução local, Node 24.24.0, npm --prefix frontend ci --ignore-scripts --no-audit --no-fund, npm --prefix frontend run build, stage igual ao da workflow, GITHUB_RUN_NUMBER=42, GITHUB_SHA=4343120f10672edca036fd9aee367049bdbe1b4f, node packaging/releases/installed-release.mjs <stage>, node packaging/homologacao/write-manifest.mjs <stage> e Compress-Archive. Conferir manifests e hashes acima sem sobrescrever artefatos anteriores. ZIP oficial de Node da workflow: SHA-256 97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc.

Roteiro privado preservado em docs/validacao/roteiro-homologacao-privada-20261229.md. Matriz de testes em docs/validacao/retomada-20261229-matriz-evidencias.md.

## Itens preservados fora da branch pública

handoff-extracted/ contém cópias integrais dos branches antigos e suporte; não foi duplicado no branch. app/ é sombra local de 217 arquivos (206 idênticos aos caminhos canônicos e 11 versões antigas de testes); fica preservado no worktree, sem substituir os arquivos da raiz. android/app/.cxx e android/build são outputs recompiláveis. A branch inclui código/testes canônicos, fontes nativos novos, fixtures sintéticas, docs e manifesto de inputs. Complemento privado contém somente ZIP/APK pedidos, manifests, smoke, roteiro e hashes; sem bancos reais, dados pessoais, credenciais, chaves ou toolchains.

## Próximos passos

1. Preparar especificação, desenho técnico e plano SDD v2; obter aceite humano que cite o hash antes de retomar tarefas dependentes.
2. Corrigir os REDs de privacidade e 404 Bússola, então obter revisões independentes UX/segurança sobre o mesmo candidato imutável.
3. Instalar/testar os pacotes em máquinas reais e anexar evidência sanitizada. Não publicar release nem declarar produção aprovada.

## Complemento privado e hashes

O complemento privado sanitizado está em D:\workspace\qa-planejatech-20261229-7f4b\handoff-private-dot-20261230.zip; SHA-256 D528817F686F986E57B1E3598C4265715F4EF6CCF2B26CD56DA5DD97C2078B30. Ele contém somente os ZIP/APK pedidos, manifests, smoke, roteiro, manifesto de inputs e SHA256SUMS; nenhum keystore, dado real ou credencial. SHA-256 do manifesto de inputs versionado em docs/validacao/manifests/candidate-build-inputs-20261230.json: 8efb27a31da5a542d697135cd9eeedbb4f0a855eeb302b7c6e61d36ebfe883c7.

## Resultados históricos preservados dos handoffs de 29/12

Os recibos abaixo pertencem a candidatos anteriores e não foram repetidos nem promovidos a resultado do candidato desta branch:

- Estúdio/LGPD: handoff original registra 14/14 provas Chromium focadas, 56/56 controles de contexto, 5/5 e 8/8 provas C++/SQLite de host, três PPTX silenciosos conferidos e 3/3 provas adicionais de áudio/termo no host simulado. Não são prova de Android nativo, leitor externo, release ou aprovação legal.
- REDs de exportação/apresentação: download real do browser cancelou 0/2 tentativas de áudio; controles próprios de download também falharam; reprodução estruturada em Linux falhou antes de evidência de sincronização. Prova em leitor real continua pendente. Não substituir oráculos de bytes/hash/destino por simulação.
- Estúdio multiplataforma: compilação de diagnóstico Windows parou no guard, causa não demonstrada. Vídeo MP4 histórico de três minutos foi observado em Windows/Android em candidato anterior; matriz final, corte Android e cadência WebM permaneceram pendentes.
- Bússola: no candidato OFF histórico foram anotados 112/112 Node e 16/16 Chromium real, mais dois casos de reabertura. São evidências de outro candidato, e não mudam o atual resultado de 25/25 falhas 404.
- Os handoffs originais com esses recibos permanecem preservados nos refs públicos de transferência listados no início deste documento.

## Observação de revisão do diff

O candidato preserva uma regra final wildcard em .gitattributes que desativa text/diff/filter para todos os caminhos, inclusive arquivos .mjs e .md. git check-attr confirma text/diff unset nesses arquivos; por isso GitHub pode exibir alterações textuais como binárias. A regra já existia na árvore do candidato antes desta transferência e não foi alterada aqui. Dot deve inspecionar o conteúdo dos blobs e avaliar separadamente se essa regra global é intencional antes de qualquer PR/merge; não tratar a aparência de diff como revisão realizada.
