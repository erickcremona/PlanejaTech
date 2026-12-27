# Fixture independente de diagnóstico Android R16

**Proposta local; não executada no Android.** O R2 identificou controles fora da área visível; R3 alcançou o checkbox, mas seu atributo Android `checkable` permaneceu falso. Esta fixture discrimina UIAutomator, implementação de acessibilidade do WebView e composição do controle. Não é o PlanejaTech e não aprova seus termos ou sua atualização.

## Desenho

- Pacote exclusivo `org.example.planeja.a11yfixture`, não depurável, sem permissões, rede, credenciais, armazenamento persistente, APIs, biblioteca externa ou conteúdo de aluno. Sem vínculo com dados ou pacote do produto.
- Controle positivo Android nativo; WebView com checkbox HTML simples e checkbox HTML com DOM/estilos equivalentes à composição do aceite (label implícito, input controlado, botão habilitado pela seleção, sem backend); botão normal, checkbox desabilitado. O equivalente não é React real e não reproduz toda a aplicação.
- Duas sessões independentes: UIAutomator XML pelo adb e, após encerramento desta, instrumentação nativa Android SDK `UiAutomation` que observa `AccessibilityNodeInfo` (incluindo stateDescription) e injeta toques de tela reais apenas nos controles fictícios. A instrumentação nunca usa uma API interna da página para modificar estados.
- Cada controle habilitado terá três observações (não marcado, toque real, marcado, novo toque, desmarcado), com marcador textual independente e botão dependente. O controle desabilitado deve manter estado, botão comum jamais ser checkable. O diagnóstico de comportamento permanece separado do semântico. Se alvo, pacote, dimensão, versão ou resultado estiver ausente, classificar erro do executor, não aprovação.
- O build utiliza diretamente javac+aapt2+d8+zipalign+apksigner no SDK Android 35/Build-tools 35.0.0 já utilizado no R3. Nenhum Gradle/plugin ou download necessário. Chave descartável só para a fixture. Não há código de assinatura do produto.
- Registrar propriedades reais de emulação, imagem e versão/provider WebView; R3 não registrou a revisão exata da imagem/WebView, portanto um ensaio posterior não pode alegar igualdade histórica byte a byte.

## Plano/checklist de preparação
- [x] Definir controles e contrato de identificação/observação sem relaxar o oracle do produto.
- [x] Criar fixture HTML/Java enxuta e scripts de build/diagnóstico.
- [ ] Compilar, assinar e rodar em emulador descartável API35 user, offline (somente em nova execução autorizada, não neste preparo).
- [ ] Analisar evidência real; não confundir comportamento, semântica e execução do instrumento.

## Passos exatos para uma futura execução autorizada

1. Usar emulador **descartável**, API35 Google APIs Play Store x86_64, imagem `user`, `ro.debuggable=0`, sem produto ou dados instalados. Provisionar imagem/SDK pelo processo já aprovado; esta fixture não instala dependências. Desconectar Wi-Fi/dados na configuração do emulador de ensaio, verificar que permanece desconectado; não desativar proteções.
2. Do diretório desta fixture com SDK e JDK pré-existentes: `bash build-fixture.sh`. O script informa caminho `APK=...`; validar a saída de `apksigner verify` e `aapt2 dump permissions` (nenhuma permissão solicitada), guardar SHA-256 do APK e versões do SDK/Build Tools. A chave fica temporária e não entra no pacote/distribuição.
3. Com **único dispositivo** listado pelo `adb devices`, confirmar que é o emulador descartável. Definir `export ANDROID_SERIAL=emulator-5554` (usar serial efetivamente listado), registrar `adb -s "$ANDROID_SERIAL" shell getprop ro.build.fingerprint`, `adb -s "$ANDROID_SERIAL" shell dumpsys webviewupdate`, além de revisão da imagem SDK.
4. Instalar **somente** a fixture nova (não especificar `-r`): `adb -s "$ANDROID_SERIAL" install /caminho/fixture.apk`. Não desinstalar nenhum outro aplicativo. Usar tamanho/densidade do R3 (900×2400/320) se já configurado no emulador.
5. `python3 run-shell-probe.py shell-result.json`. A saída `OBSERVED` significa apenas coleta completa; consultar campos `behavior` e `semantic`, nunca interpretar código 0 como homologação. Alvos ausentes/ambíguos/invisíveis ou fixture fora do primeiro plano resultam em `HARNESS_ERROR`; não se faz gesto de fallback às cegas.
6. Depois que o processo UIAutomator terminar: `adb -s "$ANDROID_SERIAL" shell am force-stop org.example.planeja.a11yfixture`, então `adb -s "$ANDROID_SERIAL" shell am instrument -w org.example.planeja.a11yfixture/.ProbeInstrumentation > native-result.txt`. Procurar apenas o campo `INSTRUMENTATION_RESULT: fixtureJson=` e analisar JSON; código de instrumentação sozinho não é aprovação. A instrumentação inicia outra sessão limpa de UI em memória; o APK não é reinstalado e o armazenamento de terceiros não é acessado.
7. Comparar os oráculos independentes. Não publicar XML bruto, configuração fora do fixture, APK ou chave. Manter apenas propriedades sintéticas do resultado, derivações e versão/proveniência técnica apropriada.

### Matriz de interpretação

- Positivo nativo falha em ambos: suspeita do ambiente ou do instrumento; investigar antes de inferir defeito de WebView.
- Nativo passa; HTML simples e equivalente falham semântica, mas comportamento funciona: evidência de discrepância de acessibilidade WebView/Android, não correção automática do produto.
- HTML simples passa e equivalente falha: investigar composição/label/estilos; ainda não prova o erro do React ou do produto.
- Ambos HTML passam no fixture: achado específico do app ou ambiente anterior continua; nada justifica relaxar asserção.
- XML falha e API nativa passa para o mesmo controle: comparar sessão/informação exportada (o UIAutomator serializa diretamente `isCheckable/isChecked`; duas sessões não são evidência simultânea).
- Qualquer controle ausente, ambíguo, viewport impróprio, pacote inesperado ou falha de observação independente: inconclusivo, erro do executor. Nenhum resultado consegue declarar o gate Android R16 aprovado.

## Verificação local deste preparo
- Testes unitários do parser/oráculo Python demonstram RED (módulo ausente) e GREEN; não simularam execução Android.
- `python3 -m unittest -v test_probe_contract.py`, `python3 -m py_compile probe_contract.py run-shell-probe.py test_probe_contract.py`, `bash -n build-fixture.sh`.
- Não há SDK/adb/JDK compilador neste computador de preparo; Java não compilado, APK não produzido, UIAutomator e instrumentação não executados, nem CI iniciado.
- Não usar o fixture para afirmar que TalkBack está aprovado ou que o Android R16 está liberado.
