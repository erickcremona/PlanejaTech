# Recuperação das provas audiovisuais do laboratório fictício PlanejaTech

Recuperação independente dos artefatos CI já produzidos, sem alteração de código/produto e sem geração paga. Não se trata de homologação em dispositivo real nem de instalação do produto.

| Ambiente de laboratório | Run GitHub Actions | ID artefato | ZIP |
|---|---:|---:|---|
| Windows Edge/Electron | 51810818500 | 17858640516 | windows-lab.zip |
| Android curto | 51812578766 | 17858971724 | android-short-lab.zip |
| Android longo | 51814619807 | 17860316071 | android-long-lab.zip |

Todos os ZIPs recuperados pelo conector GitHub têm os SHA-256 esperados (ver SHA256SUMS.txt) e passaram na verificação CRC `unzip -t`. O arquivo nativo longo tem o mesmo SHA-256 e quantidade de bytes registrados no emulador (device-file-identity.txt).

## Medidas independentes

FFprobe e FFmpeg versão 7.1.6-0+deb13u1. Foram examinados todos os fluxos de mídia dos três ZIPs; o relatório JSON preserva metadados, contagem de frames e pacotes, hash de cada arquivo, retorno e stderr da decodificação completa. A amostra PCM é medida por contagem dos bytes decodificados a PCM s16le, dividida por canais × 2, sem reamostragem.

- Windows Edge e Electron, ambos em CI: MediaRecorder solicitado explicitamente como MP4 H.264/AAC produziu H.264/AAC nas resoluções 1280×720 e 1920×1080; cada clipe tem 53 quadros, duração de aproximadamente 2,206 s e áudio AAC de ~2,136 s. Decodificação integral sem erro. Solicitar somente video/mp4 produz VP9/Opus, portanto não equivale a H.264/AAC. WebM VP8/Opus também saiu nos dois tamanhos. Não é prova de um MP4 temporizado de 180 s em Windows.
- Android WebView: MP4 não suportado; 720p WebM apresentou erro no recibo; 1080p WebM contém somente 2 quadros e avisos de DTS não monotônicos na decodificação (falha para animação de qualidade; não aprovar esta rota).
- Android nativo (emulador CI): MP4 720p e 1080p curtos, H.264/AAC, vídeo exatamente 2 s e 48 quadros (24 fps); áudio AAC com 93 frames, 95.232 amostras PCM por canal a 48 kHz, duração 1,984 s. Decodificação integral sem erro.
- Android nativo longo (emulador CI): MP4 de 4.250.399 bytes, 1280×720, H.264, vídeo 180,000 s, 4.320 quadros a 24 fps, áudio AAC 48 kHz, 8.437 frames AAC, 8.639.488 amostras PCM por canal (179,989333 s). Áudio termina 10,667 ms antes do vídeo, em termos de duração decodificada. FFmpeg decodifica todos os fluxos de início ao fim sem erro. Recibo CI registra elapsed_ms=60263. Não é teste longo em 1080p.
- Voz: Windows nativo 5 opções registradas e WAV de 2,818912 s (22.050 Hz); navegador reportou zero vozes. Android nativo 9 opções registradas e WAV de 3,205 s (24 kHz); WebView reportou SpeechSynthesis indisponível. WAVs decodificam integralmente. Disponibilidade em máquina/dispositivo do professor ainda exige verificação.

## Recomendações para análise do Plano B

Usar seleção explícita de codecs e verificar arquivo real e decodificação em vez de confiar no MIME, na extensão ou no valor de isTypeSupported. Android nativo H.264/AAC tem prova de viabilidade técnica, inclusive 180 s em 720p, e merece preferência sobre o WebView de captura comprovadamente frágil. Em Windows, a prova curta favorece MP4/H.264/AAC explícito; rota de voz nativa parece mais promissora que SpeechSynthesis web. Não extrapolar para desempenho de hardware real, segurança, correção de todos os quadros, qualidade pedagógica/voz, sincronização perceptiva, acessibilidade, integração de produto, distribuição, nem durações/resoluções não medidas. Tudo aqui é mídia fictícia de QA.
