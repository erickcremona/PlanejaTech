// Exemplo didático em memória, não é uma aplicação instalada pelo toolkit.
export function criarAtendimento() {
  const solicitacoes = [];
  return {
    registrar(assunto, responsavel) {
      if (typeof assunto !== 'string' || !assunto.trim()) throw new Error('Informe o assunto.');
      if (typeof responsavel !== 'string' || !responsavel.trim()) throw new Error('Informe o responsável.');
      const solicitacao = {
        id: solicitacoes.length + 1,
        assunto: assunto.trim(),
        responsavel: responsavel.trim()
      };
      solicitacoes.push(solicitacao);
      return { ...solicitacao };
    },
    listar() {
      return solicitacoes.map(solicitacao => ({ ...solicitacao }));
    }
  };
}
