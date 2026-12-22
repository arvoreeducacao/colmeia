import { type Challenge, challengeInputSchema } from './challenge.js'

const README = `# Treino livre

Um projeto pequeno para você conhecer o ambiente antes da entrevista. **Nada aqui vale nota.**

Tudo funciona como na entrevista: o Claude Code já está aberto, os arquivos ficam ao lado e o que você trouxe na sua configuração já está instalado.

## O que experimentar

- Peça ao Claude Code para explicar \`src/cart.js\` antes de mudar qualquer coisa.
- Rode os testes. Um deles falha de propósito: peça ao agente para achar o motivo e leia a mudança antes de aceitar.
- Acrescente um cupom de desconto e peça os testes primeiro.
- Experimente o modo de planejamento, um segundo agente ou uma skill sua.

O tempo e a cota de IA são só do treino. Quando a cota acaba, o agente para. Quando o tempo acaba, o treino fecha.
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

const CART_TEST = `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addItem, createCart, total } from '../src/cart.js'

const book = { sku: 'bk-1', name: 'Livro', price: 12.5 }
const pen = { sku: 'pn-1', name: 'Caneta', price: 2 }

test('soma itens diferentes', () => {
  const cart = addItem(addItem(createCart(), book), pen, 3)
  assert.equal(cart.items.length, 2)
  assert.equal(total(cart), 18.5)
})

test('somar o mesmo item duas vezes junta as quantidades', () => {
  const cart = addItem(addItem(createCart(), book, 2), book, 1)
  assert.equal(cart.items[0].quantity, 3)
})
`

export const FREE_PRACTICE: Challenge = {
  ...challengeInputSchema.parse({
    title: 'Treino livre',
    brief: README,
    starterFiles: [
      { path: 'README.md', content: README },
      { path: 'package.json', content: PACKAGE },
      { path: 'src/cart.js', content: CART },
      { path: 'test/cart.test.js', content: CART_TEST },
    ],
    visibleCommand: 'npm test',
    checks: [{ name: 'Testes do projeto', command: 'npm test' }],
    rubric: 'O treino livre não tem avaliação.',
  }),
  id: 'free-practice',
  status: 'active',
  referenceFiles: [],
  checkReport: null,
  checkTaskArn: null,
  createdAt: new Date(0).toISOString(),
}
