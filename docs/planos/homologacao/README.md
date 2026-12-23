# Prova de instalação — PlanejaTech (candidato técnico)

**Escopo:** preparar a homologação solicitada em 23/12. A versão funcional de desenvolvimento é a main c2762685204e52972993d0c66474cdbf7b7eb4f8. A autorização anterior não é aprovação de produção. O plano SDD inicial exclui o instalador final; esta é uma prova técnica separada, sem mudar SDD, checkpoints, código da jornada ou dados reais.

## Decisão proposta
- Continuar a arquitetura aprovada: aplicativo local aberto no navegador, servidor apenas em 127.0.0.1, Node 24.24.0 e SQLite embarcados, sem Electron. Inno Setup 6 por usuário, sem elevação, em diretório próprio. Nenhum servidor, assinatura paga ou domínio. Não exigir Node, npm, Codex, Git ou banco instalado.
- Alternativas: ZIP portátil é útil para diagnosticar runtime, mas não comprova instalação; Electron adicionaria runtime/controle de janela não necessários. Um instalador assinado de produção exige decisão de assinatura e segurança posterior.
- A prova tem nome e dados próprios: PlanejaTech - Homologação, em %LOCALAPPDATA%\PlanejaTech-Homologacao\data. Sem IA nem catálogo não verificado; somente dados fictícios. Não usar manuscritos, alunos, credenciais ou outros dados reais.
- A versão de ensaio NÃO é assinada para distribuição pública. Não contornar SmartScreen ou política da organização. Não enviar para professores antes do aceite e dos gates. Instalação real em Windows 10/11 permanece separada; Windows 10 22H2 fora do suporte regular, consultar atualizações/ESU.
- Atualização: reinstalar a mesma versão apenas no ensaio, comprovar preservação de dados; desinstalador remove programa, nunca dados. Backup/restauração completos e rollback entre duas versões reais são pendentes. Não sobrescrever dados de produção.

## Procedimento e critérios de prova
1. Fixar fonte, lockfile e SHA-256 do ZIP Node oficial, compilar frontend com npm ci (sem scripts de ciclo de vida). Incluir runtime, arquivos JS necessários, build estático e avisos de licença; excluir dependências de desenvolvimento, catálogo fictício, testes, dados, credenciais e toolkit.
2. Compilar instalador Inno Setup (runner Windows 2025, sem infra paga); instalar em diretório de QA e verificar arquivos, atalho, runtime embarcado sem Node global no PATH. Verificar ausência de cópia da base dentro da aplicação.
3. Exercitar o runtime instalado com navegador de QA: criar turma/disciplina, período/aula, salvar, fechar e reabrir, conferir texto integral e ausência de pedidos do app fora de loopback. Usar apenas dados inventados. Reinstalar, conferir conteúdo/hash da base, desinstalar e conferir novamente. Registrar versões, hashes e limites; prova Windows Server não equivale a Windows 10/11 ou conta padrão.
4. Quando CI passar, disponibilizar só candidato técnico para avaliação pessoal de Erick. Verificar manualmente instalação em Windows 10 e Windows 11, sem administrador e sem ferramentas externas, atalho, navegador padrão, abertura/fechamento e retomada. Não orientar ignorar proteções; interromper se a política bloquear.
5. Antes da homologação formal: resolver review_blocked do T1 preservando execução antiga; revisar segurança/dados/UX/arquitetura; avaliar runtime SQLite RC, catálogo BNCC real, exportação, backup/restauração, atualização/rollback, assinatura, suporte e validação com professor. Só então release-check/release-validate e eventual aceite de produção.

Fontes: https://nodejs.org/en/download ; https://nodejs.org/dist/v24.24.0/SHASUMS256.txt ; https://jrsoftware.org/inno-setup/documentation/topic_setup_privilegesrequired.htm ; https://github.com/actions/runner-images/blob/main/images/windows/Windows2025-Readme.md ; https://learn.microsoft.com/en-us/windows/release-health/release-information/ (consultadas em 23/12/2026).
