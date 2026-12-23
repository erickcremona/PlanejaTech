import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarAtendimento } from './atendimento.mjs';

describe('Atendimento', () => {
  test('fase de registro: toda solicitação tem assunto e responsável', () => {
    const atendimento = criarAtendimento();
    assert.deepEqual(atendimento.registrar('Impressora', 'Pessoa A'), {
      id: 1, assunto: 'Impressora', responsavel: 'Pessoa A'
    });
    assert.throws(() => atendimento.registrar('Sem responsável', ' '), /responsável/);
    assert.throws(() => atendimento.registrar('', 'Pessoa B'), /assunto/);
    assert.equal(atendimento.registrar('Outra solicitação', 'Pessoa B').id, 2);
  });

  test('fase de consulta: lista completa em ordem, sem alterar o registro', () => {
    const atendimento = criarAtendimento();
    assert.deepEqual(atendimento.listar(), []);
    const primeira = atendimento.registrar('Impressora', 'Pessoa A');
    const segunda = atendimento.registrar('Rede', 'Pessoa B');
    primeira.responsavel = 'Alteração fora do registro';
    const lista = atendimento.listar();
    assert.deepEqual(lista, [
      { id: 1, assunto: 'Impressora', responsavel: 'Pessoa A' }, segunda
    ]);
    lista[0].assunto = 'Alteração em cópia';
    lista.pop();
    assert.equal(atendimento.listar()[0].assunto, 'Impressora');
    assert.equal(atendimento.listar().length, 2);
    assert.deepEqual(criarAtendimento().listar(), []);
  });
});
