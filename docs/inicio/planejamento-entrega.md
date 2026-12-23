# Planejar como o produto chega ao usuário

Não é necessário contratar servidor, comprar domínio, criar conta em loja ou conhecer comandos para começar. Antes de aprovar a implementação, converse com o responsável sobre **como as pessoas receberão o produto**. Exemplos:

- Desktop ou CLI offline: arquivo instalável/executável, teste em uma máquina representativa e procedimento de atualização. Não pressupõe loja, servidor ou domínio.
- Aplicativo mobile em loja: conta e permissões de publicação, assinatura, requisitos vigentes, testes em dispositivos e processo de atualização; servidor só se o contexto exigir.
- Web ou API/serviço: destino adequado e custos, ambiente de teste, acesso, proteção de dados, configuração, monitoramento e recuperação. Domínio, provedor e infraestrutura devem ser decisões fundamentadas, não compras automáticas.

O CTO e release-engineer registram proposta em `references/release-strategy.json`, ou em arquivo candidato relativo sob `references/`. Use o modelo `tools/<Nome>.IA.Toolkit/fabrica/templates/release-strategy.json`. Não registre chaves, senhas, tokens, informações pessoais ou valores de credenciais. O usuário responde em linguagem natural; o agente prepara os registros e explica o próximo passo.

```powershell
npm run toolkit -- release-preflight
npm run toolkit -- release-preflight --plan-file references/proposta/release-strategy.json
```

A estratégia usa `schema_version: 1`. Os tipos aceitos em `product_type` são `undecided`, `desktop`, `cli`, `web`, `api`, `mobile`, `other`. Em `distribution`: `undecided`, `local-file`, `app-store`, `hosted`, `self-hosted`. As declarações `network_required`, `persistent_data`, `external_credentials` e `public_domain` são booleanos ou `null` enquanto desconhecidas. Se houver dúvida, deixe-a aberta. Não suponha ausência de dados ou dependências.

Para web/API com entrega por hospedagem (gerenciada ou própria), conta de loja não se aplica ao destino declarado. Para mobile distribuído por loja que declara não precisar de domínio público próprio, esse item não se aplica, mesmo se usar rede. A conta de loja, os requisitos da loja (inclusive endereços eventualmente exigidos), a segurança da comunicação e a hospedagem de serviços, quando pertinentes, continuam separados. Uma aplicação hospedada ainda precisa conferir endereço e TLS, mesmo sem comprar um domínio. Uma declaração desconhecida não dispensa verificações; itens explicitamente bloqueados ou planejados são preservados.

### Antecipar avisos de instalação e confiança
Para produto instalado no computador ou dispositivo, mantenha dois itens separados do build: `installation_trust` (origem e integridade do pacote, assinatura exigida ou adequada ao canal, identidade do publicador, reputação e política da plataforma) e `target_device` (instalação e uso da mesma versão em um ambiente representativo do público, com conta comum e sem ferramentas de desenvolvimento separadas). Levante isso antes do aceite do plano, mesmo quando a distribuição for local/offline. Verifique se a identidade e o país do responsável são elegíveis para a assinatura, se há custo ou necessidade de conta/loja, e proponha alternativas com fontes oficiais atuais. Não contratar certificado, criar conta, instalar confiança ou escolher loja sem autorização. Avalie se MSIX/loja, assinatura externa ou outro formato se justifica; não suponha que assinatura equivale a reputação ou que toda aplicação exige loja.

Se o sistema mostrar aviso de reputação ou bloquear um instalador, registre o resultado como bloqueado, com versão/hash, canal, tipo de aviso e ação segura. Um aviso de reputação não é prova de malware nem de ausência dele. **Não instrua o usuário a desativar SmartScreen, antivírus, políticas ou outras proteções, nem a instalar certificados desconhecidos para contornar o aviso.** Preserve a tentativa e planeje uma distribuição confiável; não declarar o instalador aprovado por ter compilado ou rodado em CI/Windows Server. Na prova do dispositivo, observe instalação, abertura, fluxo crítico, fechamento/reabertura, atualização e desinstalação com preservação/recuperação de dados conforme o produto. Qualquer item não observado permanece pendente. Consulte a [documentação de reputação do SmartScreen](https://learn.microsoft.com/pt-br/windows/apps/package-and-deploy/smartscreen-reputation) e as [opções oficiais de assinatura Windows](https://learn.microsoft.com/pt-br/windows/apps/package-and-deploy/code-signing-options) quando aplicáveis; regras de outras plataformas devem ser pesquisadas separadamente.

Para web/API exclusivamente hospedada, as duas verificações de instalação são inaplicáveis ao destino declarado; testes no navegador, cliente ou serviço continuam exigidos pelo plano. Outros destinos não são dispensados por ausência de informação. Estes itens são orientação de planejamento, não novos gates de adoção nem atestado de segurança. Não altere um plano aprovado apenas para registrar este achado; reavalie proposta e vínculo se a estratégia mudar.

O relatório enumera passos, responsáveis sugeridos e ações em português. Separe:

- `pending`: falta entender ou verificar; não significa que existe uma falha.
- `planned`: ação e responsável registrados no documento, sem confirmação de execução.
- `blocked`: impedimento declarado, inconsistência ou evidência inválida; explique o que falta.
- `not_applicable`: derivado de declarações específicas do planejamento, não constatado automaticamente no produto; reavalie se o escopo mudar.
- `observed`: registro local de evidência conferido quanto a estrutura, data, vínculo e hash; não autentica responsável nem comprova sozinho execução real.

Cada item pode ser registrado no objeto `checks`, pela ID retornada pelo comando. Para `planned` ou `blocked`, informe `action` e `responsible` como textos sanitizados significativos. O resultado inclui `plan_reference` para itens planejados ou bloqueados: localização relativa do documento e ponteiros JSON da ação e do responsável específicos. O agente deve consultar esses campos já sanitizados localmente e explicar a situação concreta em linguagem comum, em vez de repetir a ação genérica do relatório. Não ecoar conteúdo livre, credenciais ou caminhos privados ao usuário desnecessariamente. Não marque `not_applicable` por conta própria: só as escolhas expressas da estratégia justificam dispensa contextual.

### Registrar observações sem alterar o plano SDD

Mantenha a estratégia sob `references/` com as ações e responsáveis planejados e os estados `planned`. Após aprovação, não altere esse documento simplesmente para registrar o resultado de uma verificação: o inventário do SDD inclui referências e a alteração pode invalidar checkpoints. Anote observações em `qa-artifacts/release-preflight/observations.json`, fora do inventário, no seguinte formato (exemplo de estrutura, não evidência):

```json
{
  "schema_version": 1,
  "strategy_binding_sha256": "HASH_DA_ESTRATEGIA_ATUAL",
  "checks": {
    "artifact_build": {
      "status": "observed",
      "evidence_path": "qa-artifacts/release-preflight/build.json",
      "evidence_sha256": "HASH_DOS_BYTES_DA_EVIDENCIA"
    }
  }
}
```

O índice operacional só complementa itens explicitamente registrados como `planned` na estratégia. Não cria itens, não altera ação/responsável, não substitui `blocked`, nem sobrepõe observação inline anteriormente registrada na proposta. Entradas inválidas, desatualizadas ou conflitantes são sinalizadas como bloqueadas; preserve o histórico e reconcilie as evidências pelo vínculo atual. Se o plano aprovado realmente mudar, reavalie a estratégia e os aceites antes de continuar. Registros inline de observação são aceitos para compatibilidade com propostas ainda não consolidadas; após checkpoint, use apenas o índice operacional. Este relatório e o índice não constituem recibo de homologação.

Para `observed`, forneça um `evidence_path` relativo sob `qa-artifacts/release-preflight/` e o `evidence_sha256` do arquivo JSON. O registro deve conter `schema_version:1`, `check_id`, `strategy_binding_sha256` retornado pelo relatório, `observed_by`, `observed_at` UTC e `statement` (conclusão sanitizada baseada na evidência inspecionada). Mantenha ação e responsável planejados ao acrescentar o registro; mudar contexto, escolhas, ações ou responsáveis invalida os vínculos anteriores. O agente registra somente fatos reais. Nenhuma evidência modelo ou texto de exemplo libera um item. Não inclua o conteúdo de credenciais nem arquivos de configuração nesse diretório.

O comando é **somente leitura e orientativo**, não acessa a rede, contas, servidores, segredos ou ferramentas externas. Não cria novo gate SDD, não bloqueia a descoberta e não confirma disponibilidade do ambiente. `review_ready` significa apenas que os registros de planejamento não têm pendências detectadas. A aprovação humana do plano, a entrega válida, a verificação de ambiente e os critérios/aceites de homologação e produção continuam separados. Antes de executar qualquer publicação, siga [publicação](publicacao.md).

O plano de operação deve acompanhar o produto. O agente pode partir do modelo opcional `fabrica/templates/release-runbook.md` e adaptar a linguagem ao usuário: responsável, contato de suporte, instalação/atualização, como detectar erros, testes críticos, recuperação de versão, restauração dos dados se houver, e estimativas de custos com fonte, moeda e período. Para produto simples, instruções curtas são suficientes; não instituir monitoramento remoto ou infraestrutura desnecessária.
