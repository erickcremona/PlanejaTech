export function diagnoseWindowsLaunchFailure(message) {
  if (typeof message !== 'string' || !message.trim() || message.length > 4096) throw new Error('informe o texto do erro, até 4 KiB');
  const text = message.toLowerCase();
  if (/npm\.ps1/.test(text) && /execution policy|running scripts is disabled|script execution is disabled/.test(text))
    return { cause: 'powershell_execution_policy', explanation: 'PowerShell bloqueou o launcher npm.ps1 antes de executar o toolkit.', recovery: ['npm.cmd run toolkit -- doctor --quick', 'node .\\node_modules\\npm\\bin\\npm-cli.js run toolkit -- doctor --quick'], administrator_required: false };
  if (/appcontainer|access is denied|permission denied|eperm|eacces|operation not permitted/.test(text))
    return { cause: 'host_process_or_filesystem_restriction', explanation: 'A falha ocorreu ao iniciar processo ou acessar recurso; não é evidência de Execution Policy do PowerShell.', recovery: ['node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs doctor --quick', 'npm.cmd run toolkit -- doctor --quick quando npm.cmd estiver disponível', 'registre processo, caminho e código do erro para o administrador do host; não altere políticas'], administrator_required: false };
  return { cause: 'unclassified', explanation: 'A evidência não distingue launcher, processo e permissão de arquivo.', recovery: ['tente Node direto ou npm.cmd se disponíveis', 'registre o código e o caminho afetado para diagnóstico do host'], administrator_required: false };
}
