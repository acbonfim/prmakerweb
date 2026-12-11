import { PrTarget } from './pr-inbox.service';

/**
 * Pedido de "Revisar com IA" para a conversa do Mako: revisão completa (diff, Base Solvace, banco quando precisa e código) e, no
 * fim, a análise com os botões do PR (escolha com `pr`) — quem publica no GitHub é a pessoa, pela tela, com a conta dela.
 */
export function prReviewPrompt(p: PrTarget & { authorName?: string | null; card?: string | null }): string {
  const branches = p.source && p.target ? `${p.source} → ${p.target}` : '';
  const card = p.card ? `card #${p.card}, ` : '';
  const who = p.authorName ? `, autor ${p.authorName}` : '';
  return [
    `Revise o PR ${p.url ?? ''} (${p.repository} #${p.number}, ${card}${branches}${who}) como revisor sênior, com profundidade:`,
    `1. Diff: leia o diff completo com prmake_pr_diff (repository "${p.repository}", number ${p.number}; card = a chave desta conversa). ` +
      `Quando o trecho não bastar, leia o arquivo inteiro com prmake_github_file na branch ${p.source ?? 'de origem'}.`,
    '2. Base Solvace antes do código: prmake_base_search → prmake_base_get → prmake_base_impact para as regras (RN), casos de uso, telas, ' +
      'endpoints e tabelas que o PR toca — confira se o código respeita as regras e quem mais é afetado.',
    '3. Banco, quando a mudança depender de dados, estrutura de tabela, procedure ou SQL: consulte só com SELECT (somente leitura), pelas ' +
      'ferramentas de banco que você já usa nas análises; diga qual banco/ambiente consultou. Nunca altere dados.',
    '4. Código: padrões (prmake_standards_check quando houver), segurança, performance, tratamento de erro, testes e efeitos colaterais.',
    'Escreva a análise em markdown, em português claro, pronta para a conversa do PR: **Resumo**, **O que está bom**, **Problemas** ' +
      '(cada um com arquivo:linha, gravidade e sugestão), **Riscos e impacto** e **Recomendação**.',
    `No fim, responda com prmake_case_reply: text = SÓ a análise (é o texto que vai para o PR) e choice.pr = {repository: "${p.repository}", ` +
      `number: ${p.number}${p.url ? `, url: "${p.url}"` : ''}, recommend: approve | request-changes | comment | close}. ` +
      'Os botões (Aprovar, Pedir mudanças, Só comentar, Fechar) aparecem para mim: eu reviso o texto e publico no GitHub com a minha conta. ' +
      'Você não aprova, não pede mudanças, não comenta no PR e não mescla.'
  ].join('\n');
}
