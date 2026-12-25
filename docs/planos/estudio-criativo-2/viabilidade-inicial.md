# Estúdio Criativo 2.2 — prova inicial (25/12/2026)
Aceite de escopo, protótipo e execução: 25/12/2026 às 11:36 BRT.
Base main: f49de17018570a6c99e8df5f32c069424724cde0. Nenhum estado SDD anterior foi alterado.
Contexto e especificação candidatos estruturalmente válidos; system-design-assess: required (EC-01/04/06/07). Aprovação de execução não substitui gate de arquitetura/revisão.
## Viabilidade observada, laboratório Linux
Fixture sintética não musical, 2 s, cores em movimento e sinal senoidal de teste (sem música protegida, credenciais ou dados reais).
* Encoder FFmpeg 7.1.6 instalado no laboratório (build GPL com libx264): H.264/AAC 1280×720 e 1920×1080, 2.000 s, 1.608.952 e 3.247.381 bytes; decode integral por ffmpeg sem erro, frames distintos, áudio médio -21,1 dBFS. Não implica autorização de redistribuição do encoder.
* Chromium 158 local: MediaRecorder anunciou generic MP4 e WebM, mas não AVC/AAC explícitos. MP4 real contém VP9/Opus, WebM contém VP8/Opus; 720p e 1080p decodificaram. MP4 2,205s; faixa de áudio 2,117–2,122s, áudio médio -23 dBFS, frames inicial/final distintos. MP4 sozinho não garante H.264/AAC; não rotular como compatível com PowerPoint só pela extensão.
* SpeechSynthesis presente, zero vozes disponíveis no laboratório. Não comprova voz exportável.
* Windows instalado, Android, voz gravável, 180s/performance, PPTX com reprodução de áudio, direitos de redistribuição e orçamento ainda não comprovados. Não habilitar recurso sem evidência.
## Pesquisa
Contexto e preparação de domínio candidatos conferidos no contrato. A coleta local oficial recusou proxy sem política de destinos públicos verificada. Coleta no executor GitHub Actions autorizado com permissões de leitura, sem credenciais persistentes, será executada separadamente. Não remover proxy nem inventar recibos.

## Continuação: leitor de apresentação e pesquisa validados
* Fixture PPTX com dois slides editáveis e arquivo H.264/AAC incorporado foi reaberta por python-pptx e convertida por LibreOffice Impress real; PDF de 2 páginas e textos conferidos. Bytes da mídia incorporada iguais ao MP4 original. Isso NÃO comprova reprodução do áudio no leitor externo, nem música contínua entre slides.
* Coleta oficial e renovação por workflow 51805066761 com 7 fontes: specialist-check pronto; especialista instalado em clone isolado, consulta atual registrada e validada. Tentativas anteriores preservaram bloqueios verdadeiros (fontes indisponíveis e HTML variável). O relatório de capacidades será renovado pelo toolkit no executor HTTPS autorizado.
