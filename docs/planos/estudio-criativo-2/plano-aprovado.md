# Estúdio Criativo 2.0 — Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Criação de kits pedagógicos, vídeos narrados e musicais, slides editáveis e apresentações completas para sala de aula, com personagem livre por IA.
**Architecture:** módulos comuns React/Node/SQLite, adaptadores de composição local por superfície e fronteira nativa mínima. Preservar projeto existente e revisão por versão.
**Tech Stack:** React/Vite, Node ≥24.14, SQLite, Electron, WebView Android; Web Audio/MediaRecorder, Media3/TTS, encoder e PPTX a provar.
**Spec:** docs/superpowers/specs/2026-12-25-estudio-criativo-2-design.md.
**Base:** main f49de17018570a6c99e8df5f32c069424724cde0. Precheck design ready com zero erros, capability-status current para contexto precedente; SDD ainda indica jornada guiada histórica. Não libera nova fase por inferência.

## Global Constraints
- Preservar 3 interfaces, identidade Android e assinatura permanente, versão crescente e downloads conjuntos após CI verde.
- 24 cenas/180s alvos, 8MiB imagem, 20MiB áudio, 50MiB clipe, 250MiB projeto, 720p/64MiB e 1080p/128MiB após prova; blocos <=1MiB.
- Offline por padrão; IA só sob pedido, sem envio de identificadores de crianças, cobrança automática ou fallback. Mídia própria/original/autorizada. Voz com consentimento; QA fictício.
- Edição invalida revisão, duplicação não transfere aceite, exportação preserva original, cancelamento e reinício recuperáveis. 44px, teclado, contraste, redução de movimento. Não declarar aprovação formal, IA real ou segurança de produção sem prova.

## Review Focus
1. Permissão de microfone negada, voz local/modelo/codec ausente: alternativa explícita e continuar offline (3,4,6).
2. Arquivo malformado, taxa de memória, tamanho, disco insuficiente, cancelamento e processo interrompido (1,3,4).
3. Personagem regenerado ou rejeitado: versão anterior sem alterações e mesma referência nos conteúdos aceitos (2,6).
4. Música continua indevidamente após troca/pausa de slide; PPTX leitor não reproduz áudio; PDF não é vídeo (5).
5. Migração e atualização reais com mídia e dados anteriores, não apenas reinstalação (1,7).

## Tarefa 0 — descoberta e viabilidade técnica
Arquivos: docs/planos/estudio-criativo-2/{context-candidate.json,functional-spec.json,technical-design.json,business-plan-v2.json,technology-decision-proposal.json,architecture-decision-proposal.json}, visual e aceites.
- [ ] Renovar contexto candidato, pesquisa/recibos oficiais, especialista, consulta e hashes. Avaliar N3/N4 e pareceres aplicáveis (microfone, persistência, codecs/pacote, IA); não alterar aprovados nem falsificar gates. Reavaliar capacidades e licenças antes de dependências. Preparar proposta de fase independente se SDD histórico não concluído.
- [ ] Provar MP4 16:9 com faixa áudio não muda e vídeo real em browser local Windows, Electron instalado e Android emulador. Usar fixture sintética original não musical de 2s com dois segmentos e voz fictícia; medir resolução 720p/1080p, duração, recursos, codec, áudio e reabertura. Comparar encoder local redistribuível e Media3 Android; verificar dependências e licenças. Provar TTS gravável quando voz local disponível e PPTX com áudio em leitor real. Se recurso indisponível não fingir; proposta de alternativa visível. Aprovação específica de instalação/serviço comercial quando necessária.
- [ ] Validar SDD e arquitetura pelos contratos do toolkit; revisão independente conforme regras, registrar bloqueios. Aceite técnico e plano antes de liberar implementação.

## Tarefa 1 — acervo e armazenamento versionado
Arquivos: modificar src/runtime/database.mjs, src/runtime/local-app.mjs; criar src/modules/estudio2/{store,assets,validate}.mjs; testes tests/estudio2-store.test.mjs, tests/estudio2-assets.test.mjs.
Interface: openStudioStore(dir).handle(input) list/get/save/duplicate/approve; openMediaStore(dir).beginUpload(meta), appendChunk(id,offset,bytes), complete(id), abort(id), read(id,range). Asset: id, kind, mime, bytes, sha256, authorization, provenance, revision. Projeto: title, age, theme, objectives, scene/slide/track refs, characterVersionIds, revision, checkedRevision.
- [ ] Testar v18→v19 com projeto legado preservado, backup/restore, upload em partes, hash inválido e offset fora de ordem, conteúdo falso/path traversal, autorização, tamanho, cancelamento, espaço, conflito, duplicata sem aceite; rodar node --test tests/estudio2-{store,assets}.test.mjs e observar red.
- [ ] Implementar migração aditiva, storage privado versionado, quota e gravação atômica e API session/CSRF com refs opacas. Backup DB + manifest de mídia consistente; rejeitar inválidos, sem paths livres. Executar testes e regressão anterior; commit focal.

## Tarefa 2 — galeria, criação rápida e personagem livre
Arquivos: frontend/src/estudio.jsx, creative.css; novos frontend/src/studio2/{StudioHome,QuickCreate,Library,CharacterEditor}.jsx, studio.css; src/modules/estudio2/proposals.mjs; tests/estudio2-proposals.test.mjs, frontend/tests/estudio2-create.spec.mjs.
Interface createOfflineProposal({theme,age,objectives,kinds,style,characterDescription}) → draft; applyProposal(project,proposal,expectedRevision) após aceite; character {id,revision,name,description,style,approvedAssetId}.
- [ ] Teste red: kit Animais da floresta, “Luna, raposa de laço roxo” (nome livre); proposta rejeitada/nova não altera rascunho, usuário aprova versão; duas cenas e slides usam mesmo id/revisão; nova versão não modifica anteriores. Modo IA desligada zero chamadas. Executar unit e Playwright.
- [ ] Implementar o padrão visual aprovado, galeria, formulário express, proposta revisável, biblioteca de projetos, edição/registro do personagem e imagem manual autorizada. Sem simular mídia que não existe. Testar retomada e fidelidade desktop/Android, 320–1440px, zoom 200%, paisagem, teclado. Commit.

## Tarefa 3 — gravação, narração, música e efeitos
Arquivos: frontend/src/studio2/{AudioPanel,NarrationPanel}.jsx, audio-engine.mjs; Android Manifest/MainActivity.java (bridge restrito a origem e runtime permission), desktop/main.mjs/policy.mjs; tests/estudio2-audio.test.mjs, frontend/tests/estudio2-audio.spec.mjs.
Interface probeAudioCapabilities(), recordNarration({signal}), synthesizeNarration({text,voice,signal}) se disponível, mixAudio({tracks,duration,signal}) com offsets, volumes 0–100, fade e ducking.
- [ ] Teste red: negar microfone não impede importação; voz local ausente informa alternativa; import válido de áudio próprio, falha/truncamento/cancelamento. Mix real de fixture de voz e som de teste sem clipping, duração e sincronização, volume/fade/ducking; medir e reabrir.
- [ ] Implementar gravação com consentimento no momento, voz local/verificada, importação audio autorizada, edição e preview. Trilhas originais/autorizadas e efeitos com origem/licença, nenhuma busca de música protegida, sem cópia de chave. Testar liberação de recursos, falha segura, três interfaces. Commit.

## Tarefa 4 — editor audiovisual, MP4 real com áudio
Arquivos: preservar animation.jsx / animation-render.mjs / animation-export.mjs legado e extrair componentes comuns; frontend/src/studio2/{VideoEditor,Timeline}.jsx, compose.mjs e adaptadores selecionados na Tarefa 0. Android bridge dedicado AV por partes e SAF; desktop policy/encoder local. tests/estudio2-compose.test.mjs; frontend/tests/estudio2-video.spec.mjs.
Interface composeVideo(snapshot,{format:'mp4',width,height,fps,signal,onProgress}) → receipt {format,duration,resolution,audio,video,sha256}; snapshot imutável de revisão aprovada.
- [ ] Testar red: 3 cenas editáveis com personagem livre aprovado, transições, legenda, voz e trilha/efeito; saída real com vídeo e áudio válidos, frames início/fim, sincronia ±250ms alvo e áudio audível (não mudo), 16:9, duração, cap, memória; cenário 180s e 1080p quando prova permitir. Cancelar no meio, sem arquivo parcial ou dados perdidos, erro de codec sem fallback oculto.
- [ ] Implementar composição, timeline, preview, escolha explicitada de formato/resolução, fila limitada; saída segura via seletor nativo/caminho local, validar conteúdo e não só MIME. Retomar/guardar sem regravar original. Testar E2E real nas 3 superfícies e analisar mídia no destino. Commit.

## Tarefa 5 — slides com narração e músicas, modo aula e arquivos
Arquivos: frontend/src/studio2/{SlideEditor,PresentationPlayer,ExportCenter}.jsx; src/modules/documentos/{slides,pedagogical-kit}.mjs; tests/estudio2-presentations.test.mjs, frontend/tests/estudio2-slides.spec.mjs.
Interface slide {id,title,objects,animation,transition,duration,mediaRefs,audioRefs,interaction}; presentation {slides,backgroundAudioRefs,playbackMode}; buildPresentation(project,{format:'pptx'|'pdf'|'offline'}) → receipt mídia preservada/limitações.
- [ ] Validar aceite do complemento visual 2.2, editor de slides com música/narração por slide e global (sem refazer padrão aprovado). Teste red: criar do zero ou reaproveitar filme/kit; personagem livre, imagem, texto, vídeo; reorder, música contínua/por slide, mute, avançar/voltar/pausar, automação e ritmo manual, animação reduzida, perguntas/pausas. Confirmar áudio em troca e voz audível.
- [ ] Implementar editor e modo apresentação offline; PPTX editável e mídia incorporada quando comprovada, PDF estático A4/16:9 sem áudio. Se formato/leitor incapaz, oferecer apresentação local e/ou MP4 com mídia, com aviso explícito. Roteiro/kit de impressão com revisão humana.
- [ ] Testar OPC/PPTX aberto em leitor real, conteúdo/ordem e áudio no leitor compatível; sem prometer mídia em PDF. Testar tela pequena/projeção/textos longos. Commit.

## Tarefa 6 — IA consultiva multimodal e personagem informado
Arquivos: integrar catálogos/assistentes existentes, src/modules/estudio2/ai-proposals.mjs, frontend/src/studio2/CreativeAssistant.jsx; tests/estudio2-ai.test.mjs, frontend/tests/estudio2-ai.spec.mjs.
Interface probeCreativeCapabilities(connection) → text,image,speech,video,music + origem/custo, requestCreativeProposal({type,description,style,approvedCharacterId,costLimit,authorizationId}) → proposal; acceptCreativeProposal(id,expectedRevision).
- [ ] Testar red: personagem descrito livremente e referido em cenas e slides; imagem gerada quando modelo suporta, nova proposta sem alteração automática; modelo só texto mostra descrição/importação, IA off zero chamadas, orçamento insuficiente/desconhecido bloqueia, reserva e resposta incerta sem retry pago.
- [ ] Implementar recursos de texto, roteiro, personagem visual, narração, materiais, trilhas originais se provedor e autorização verificáveis. IA nunca determina nem troca modelo; não exigir assinatura, sem chamada real em CI; não enviar identificadores/fotos/vozes de menores, não publicar. IA de vídeo/música externa opcional, não condiciona modo local.
- [ ] Testar fixture determinística e segurança/custo; geração real somente após autorização específica e validação de elegibilidade. Commit.

## Tarefa 7 — QA, atualização e entrega conjunta
Arquivos: frontend/tests/estudio2-*.spec.mjs, desktop/installed-e2e.mjs, android/qa-e2e.mjs, android/qa-media-checkpoint.sh, packaging/releases/prepare.mjs, workflows; docs/validacao/estudio-criativo-2.md.
- [ ] Criar massa fictícia de professor, três faixas, turmas, planos, biblioteca anterior e projetos de mídia. E2E: gerar, editar, aceitar/recusar/regenerar personagem, filme narrado e musical real, exportar e reproduzir, slides com áudio, documentação, recuperação, limites, privacidade, redução de animações e versionamento.
- [ ] Android user emulator + checkpoint de renderização aprovado, desktop Windows instalado, web Linux/Windows; validar formatos reais, sons e duração, não contar pacote como prova. Provar upgrade a partir de 6.5.100030: perfil, planos, alunos, mídia, preferências, vídeos e slides intactos. Verificar segredo apenas em ambiente main, certificado pinado intacto, versão incrementada. Pareceres independentes de UX, segurança, dados e arquitetura aplicáveis; formal distinto de consultivo.
- [ ] npm test, npm run check, npm run verify, node --test --test-concurrency=4 --test-timeout=120000 tests/*.test.mjs packaging/homologacao/*.test.mjs desktop/*.test.mjs, build frontend, E2E CI. PRs focados; integrar somente após CI verde e autorização, testar postmerge e publicar 3 artefatos conjuntos. Verificar catálogo e links diretos, versão e hash. Entregar APK, Windows, web, roteiro click-only no celular. Teste físico continua pendente até relato do Erick.
- [ ] Registrar achados confirmados no fluxo IntegraTech, de forma agnóstica: export multimídia verificável, privacidade/proveniência, preparação/atualização, testes por interface, perda de emulador e custo/assinatura. Não declarar pareceres formais nem produzir release de produção por homologação.

**Critério final:** kit fictício completo e editável, com personagem descrito livremente, vídeo narrado e musical, apresentação em sala com áudio, slides editáveis e PDF de impressão; aprovação do professor, reabertura e atualização sem perder dados. Todas as funcionalidades testadas e limitações por hardware/codec/provedor/leitor explicitadas.
