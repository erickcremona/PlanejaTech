# Triagem do feedback de adoção

Esta rota recebe somente pacote sanitizado exportado pelo projeto adotado:

```powershell
npm run toolkit -- feedback-import --file pacote-sanitizado.json
npm run toolkit -- feedback-list
```

Compare IDs/descrições técnicas para localizar recorrências. Confira evidência sanitizada e reproduza o comportamento no modelo quando possível. Classifique a causa como `modelo`, `ambiente`, `produto` ou `inconclusivo`; pedidos específicos do produto adotado não viram regra global. Prepare uma alteração pequena e genérica somente quando evidência apontar para comportamento do IntegraTech. Nunca importe código, documentos do produto, dados pessoais ou credenciais.

Para registrar decisão, crie um JSON com `reason` e, quando promovido, `model_change: { repo, path, version }` e `evidence: { validation }`, depois execute:

```powershell
npm run toolkit -- feedback-triage --id TF-ID-ESTAVEL --status triado --file decisao.json
```

Estados permitidos: `triado`, `rejeitado`, `adiado` e `promovido ao modelo`. Rejeição e adiamento exigem motivo. Promoção exige caminho existente no modelo e evidência de validação. Eventos são acrescentados ao JSONL; não altere nem remova decisões antigas. Capturado/triado não significa resolvido. Registre o caminho/versão validada e só depois marque promoção.

A importação valida o lote inteiro antes de gravar. Se o mesmo ID já tiver o mesmo conteúdo técnico sanitizado, a ocorrência é ignorada e a triagem local é preservada. O resultado indica novos registros (`count`, `ids`) e ocorrências repetidas (`skipped`, `skipped_ids`). Um ID com conteúdo divergente, um item inválido ou conteúdo aparentemente sensível rejeita o lote sem acrescentar registros. Revise a divergência na origem; não altere IDs apenas para forçar a importação. Decisões vindas de outro projeto não autorizam promoção automática no modelo.

Se o registro estiver ocupado por outra operação, aguarde sua conclusão. Caso uma interrupção abrupta deixe `references/toolkit-feedback.lock`, confirme que não há captura, triagem ou importação em execução antes de limpar esse marcador; preserve o JSONL e seus históricos.
