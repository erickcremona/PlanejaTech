# Contribuir com o IntegraTech

O IntegraTech é público para uso e adoção. Relatos claros de uma adoção real, dificuldades e sugestões de linguagem são úteis, mesmo sem conhecimento de programação. A manutenção e a abertura de pull requests no repositório oficial são restritas a colaboradores autorizados pelo responsável.

## Para quem está utilizando

Abra uma issue em [IntegraTech](https://github.com/erickcremona/IntegraTech/issues) para dúvidas e melhorias não sensíveis. Informe o que queria fazer, em que etapa ficou, o resultado esperado e observado, a versão do toolkit, o provedor e o sistema operacional. Se houver uma mensagem de erro, use a parte sanitizada. Não envie projeto particular, documento privado ou credencial. Falhas de segurança seguem o [canal privado](SECURITY.md).

## Para colaboradores autorizados

Não abra um pull request no repositório oficial sem autorização prévia. Se você ainda não é colaborador, apresente sua proposta em uma issue não sensível e aguarde a decisão do responsável.

1. Trabalhe em clone/branch separado do modelo oficial. Reproduza a falha com fixture fictícia antes da correção.
2. Mantenha o toolkit neutro em tecnologia de produto. Não enfraqueça aprovações, isolamento ou vínculo de evidência para fazer um teste passar.
3. Atualize documentação/fluxo, contratos, adaptadores e baseline controlados quando necessário. Execute `npm run verify` e os testes aplicáveis. Faça uma revisão independente antes de integrar.
4. Abra um PR com motivação, teste reproduzível, riscos, limites e compatibilidade. Separe o que foi observado do que ainda precisa de prova. Não publique, implante ou use modelo pago só para provar uma mudança sem autorização.

O objetivo é ajudar uma pessoa leiga a avançar da ideia à produção de maneira compreensível, profissional e segura. [Guia de manutenção](tools/IntegraTech.IA.Toolkit/README.md) · [Matriz de capacidades](docs/inicio/confiabilidade.md).
