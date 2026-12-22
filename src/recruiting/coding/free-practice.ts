import { type Challenge, challengeInputSchema } from './challenge.js'
import type { CodingLocale } from './locale.js'

const README_PT = `# Treino livre

Um projeto pequeno para você conhecer o ambiente antes da entrevista. **Nada aqui vale nota.**

Tudo funciona como na entrevista: o Claude Code já está aberto, os arquivos ficam ao lado e o que você trouxe na sua configuração já está instalado.

## O que experimentar

- Peça ao Claude Code para explicar \`src/cart.js\` antes de mudar qualquer coisa.
- Rode os testes. Um deles falha de propósito: peça ao agente para achar o motivo e leia a mudança antes de aceitar.
- Acrescente um cupom de desconto e peça os testes primeiro.
- Experimente o modo de planejamento, um segundo agente ou uma skill sua.

O tempo e a cota de IA são só do treino. Quando a cota acaba, o agente para. Quando o tempo acaba, o treino fecha.
`

const README_EN = `# Free practice

A small project to get to know the environment before the interview. **Nothing here is graded.**

Everything works like in the interview: Claude Code is already open, the files are on the side and what you brought in your setup is installed.

## Things to try

- Ask Claude Code to explain \`src/cart.js\` before you change anything.
- Run the tests. One of them fails on purpose: ask the agent to find out why and read the change before you accept it.
- Add a discount code and ask for the tests first.
- Try plan mode, a second agent or one of your own skills.

The time and the AI budget are only for the practice. When the budget ends, the agent stops. When the time ends, the practice closes.
`

const PACKAGE = `{
  "name": "practice-cart",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
`

const CART = `export function createCart() {
  return { items: [] }
}

export function addItem(cart, item, quantity = 1) {
  const existing = cart.items.find((line) => line.sku === item.sku)
  if (existing) {
    existing.quantity = quantity
    return cart
  }
  cart.items.push({ sku: item.sku, name: item.name, price: item.price, quantity })
  return cart
}

export function total(cart) {
  return cart.items.reduce((sum, line) => sum + line.price * line.quantity, 0)
}
`

const cartTest = (names: {
  book: string
  pen: string
  different: string
  same: string
}) => `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addItem, createCart, total } from '../src/cart.js'

const book = { sku: 'bk-1', name: '${names.book}', price: 12.5 }
const pen = { sku: 'pn-1', name: '${names.pen}', price: 2 }

test('${names.different}', () => {
  const cart = addItem(addItem(createCart(), book), pen, 3)
  assert.equal(cart.items.length, 2)
  assert.equal(total(cart), 18.5)
})

test('${names.same}', () => {
  const cart = addItem(addItem(createCart(), book, 2), book, 1)
  assert.equal(cart.items[0].quantity, 3)
})
`

const practice = (id: string, title: string, readme: string, test: string): Challenge => ({
  ...challengeInputSchema.parse({
    title,
    brief: readme,
    starterFiles: [
      { path: 'README.md', content: readme },
      { path: 'package.json', content: PACKAGE },
      { path: 'src/cart.js', content: CART },
      { path: 'test/cart.test.js', content: test },
    ],
    visibleCommand: 'npm test',
    checks: [{ name: 'npm test', command: 'npm test' }],
    rubric: 'The free practice is not graded.',
  }),
  id,
  status: 'active',
  referenceFiles: [],
  checkReport: null,
  checkTaskArn: null,
  createdAt: new Date(0).toISOString(),
})

const PRACTICES: Record<CodingLocale, Challenge> = {
  pt: practice(
    'free-practice',
    'Treino livre',
    README_PT,
    cartTest({
      book: 'Livro',
      pen: 'Caneta',
      different: 'soma itens diferentes',
      same: 'somar o mesmo item duas vezes junta as quantidades',
    }),
  ),
  en: practice(
    'free-practice-en',
    'Free practice',
    README_EN,
    cartTest({
      book: 'Book',
      pen: 'Pen',
      different: 'adds different items',
      same: 'adding the same item twice sums the quantities',
    }),
  ),
}

export const freePractice = (locale: CodingLocale): Challenge => PRACTICES[locale]

export const isFreePractice = (challenge: Challenge): boolean =>
  challenge === PRACTICES.pt || challenge === PRACTICES.en
