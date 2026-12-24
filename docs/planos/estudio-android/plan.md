# Plano incremental
1. [ ] Remover pergunta de IA nos dois launchers Windows; testar prova técnica e queda segura; conservar consentimento de uso.
2. [ ] Provar runtime Android, empacotamento e isolamento; documentar SDK/NDK, bibliotecas, origem e versões.
3. [ ] Reusar o frontend e os módulos de domínio; adaptar ciclo de vida, layout Android e documentos nativos; preservar dados locais e integrações.
4. [ ] Criar script de QA, fixtures e testes de ponta a ponta por funcionalidades, offline, retomada e segurança; executar nos ambientes disponíveis.
5. [ ] Verificar disponibilidade da conta GPT/modelo Luna 6 por fluxo oficial, com dados neutros e confirmação de franquia, sem publicar tokens nem abrir cobrança.
6. [ ] Abrir PR(s), corrigir falhas, integrar com CI verde; gerar APK e relatório de evidências. Registrar pendências de homologação e ajustes do IntegraTech.

### Evidências intermediárias 24/12
- PR #7 PlanejaTech (preparação automática web/desktop) integrado após CI PR e push verdes; alterações de consentimento e geração preservadas.
- Candidato Android 097e2221 passou build Vite, testes de composição e conferência do runtime no runner; primeiro build APK parou em sdkmanager: command not found (run 51662113974). Ajuste de etapa zero: instalar ferramenta oficial Android CLI com SHA-256 fixo, SDK no diretório temporário, licença padrão no runner e caminhos explícitos. Nenhum SDK ou APK foi atestado naquela execução.
