# Arte própria — incremento candidato
Aprovado o visual geral do Estúdio Criativo e a evolução por etapas. Esta variante
operacional acrescenta preparação local de instruções para um serviço de imagens
escolhido pelo professor, sem acionar a conta nem fazer cobrança. O comando de
cópia usa apenas a escolha explícita entre temas, estilos, público e formato; não
lê o tema livre do kit, turma, perfil, alunos, agenda ou outros registros. A geração
externa não é uma função habilitada neste candidato. O professor pode trazer
uma ilustração que produziu em outra ferramenta; o aplicativo não afirma que
ela foi gerada por um modelo específico.

## Fronteira de importação
- PNG/JPEG selecionado explicitamente, máximo 5 MiB/12 MP. Rejeitar tipo divergente,
  dimensões fora da faixa, erro de decodificação e qualquer formato não permitido.
- Web e Desktop leem o arquivo via seletor do navegador e descartam a referência ao original após normalização;
  Android usa ACTION_OPEN_DOCUMENT apenas para o URI escolhido, sem permissão
  ampla e sem habilitar o acesso file/content no WebView. Nenhum caminho,
  nome de arquivo, EXIF, texto ou original é armazenado.
- Uma imagem RGB de até 320 × 320 por kit, destinada a ilustração pequena, não
  impressão fotográfica A4. A API verifica dimensões, formato base64 canônico
  e número exato de bytes. O renderer mostra pixels em canvas, não interpreta
  HTML/SVG nem carrega URL externa. A API criativa limita o corpo a 768 KiB;
  os demais endpoints continuam limitados a 64 KiB. A lista omite pixels; a
  reabertura solicita o kit específico com sessão e perfil.
- Edição de arte invalida revisão e requer salvar; duplicação mantém o conteúdo
  mas não o aceite. Nenhuma transferência automática. A orientação explícita
  proíbe fotografias ou dados de crianças nos materiais de IA.

## Validação prevista e limites
Testes Node: sessão, perfil, CSRF existentes, preservação após reinício,
duplicação, invalidação, tipo/forma/dimensões/limites inválidos e isolamento do
limite HTTP. Web e Electron: arquivo fictício, erro, prévia, revisão, exportação e
reabertura. Android: seletor real DocumentsUI para PNG fictício, prévia, impressão
e retomada. Os testes reais de UI são requeridos no CI e não equivalem a teste
em celular físico. Requer parecer independente sobre a fronteira nativa e
persistência antes de produção; não usar dados reais nesta homologação.
