# Frontend desktop adicional — plano de desenvolvimento
> Execute por etapas, testes primeiro, evidências por versão, sem declarar aprovação formal pendente.
Objetivo: a web permanece; o professor abre uma janela Windows e alterna entre as duas opções sem perder dados.
Spec: design.md.
1. Testar lease concorrente de sessão local, rejeitar vínculo simbólico/caminho inválido e reuso após fechar. Implementar packaging/homologacao/session-lock.mjs e acoplar nos lançadores web e desktop; preservar ACL e manifestos.
2. Testar política de navegação, origem, download e URLs externas permitidas; criar desktop/policy.mjs e desktop/main.mjs. Preparação/consentimento nativo, mesma composição de domínio, encerramento gracioso, bloqueio de outra instância, nenhuma janela externa privilegiada. Testar política e lógica local.
3. Empacotar a distribuição oficial Electron com hash fixo; copiar apenas assets React e recursos de domínio, manifesto exato; Inno Setup sem assinatura, usuário, instalação independente e sem dados de aplicação no payload. Incluir licenças. Testar E2E no executável instalado (Playwright Electron), gravação, reabertura, uso web da mesma base, download, isolamento, impressão; instalar/reinstalar/desinstalar preservando dados. Registrar os pontos não executados.
4. Executar novamente todas as suítes aplicáveis e CI. Revisão técnica consultiva no código e evidências; não atribuir recibos formais. Integrar branch apenas após checks verdes e confirmar main.
