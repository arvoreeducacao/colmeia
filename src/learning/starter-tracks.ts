import type { Exercise, Track } from './content.js'

type OptionInput = [id: string, text: string, correct?: boolean, feedback?: string]

const exercise = (
  id: string,
  prompt: string,
  options: OptionInput[],
  extra: { from?: string; body?: string } = {},
): Exercise => ({
  id,
  prompt,
  from: extra.from ? { name: extra.from } : null,
  body: extra.body ?? null,
  options: options.map(([optionId, text, correct = false, feedback]) => ({
    id: optionId,
    text,
    correct,
    feedback: feedback ?? null,
  })),
})

const scam = (id: string, from: string, body: string, isScam: boolean, feedback: string) =>
  exercise(
    id,
    'Golpe ou não?',
    [
      ['scam', 'Golpe', isScam, feedback],
      ['safe', 'Seguro', !isScam, feedback],
    ],
    { from, body },
  )

const allowed = (id: string, body: string, ok: boolean, feedback: string) =>
  exercise(
    id,
    'Pode mandar?',
    [
      ['yes', 'Pode', ok, feedback],
      ['no', 'Não pode', !ok, feedback],
    ],
    { body },
  )

export const starterTracks: Track[] = [
  {
    id: 'security',
    title: 'Segurança',
    required: true,
    audience: { kind: 'everyone' },
    units: [
      {
        id: 'phishing',
        title: 'E-mail falso',
        icon: 'envelope-simple',
        lessons: [
          {
            id: 'scam-or-not',
            title: 'Golpe ou não?',
            kind: 'judge',
            exercises: [
              scam(
                'expiring-password',
                'Equipe de TI <ti@examp1e-suporte.com>',
                'Sua senha expira hoje. Clique no link em até 1 hora para manter o acesso.',
                true,
                'Prazo curto e endereço estranho são sinais clássicos de golpe.',
              ),
              scam(
                'calendar-invite',
                'Agenda',
                'Convite: reunião de planejamento na quinta, às 10h. Aceite ou recuse pelo calendário.',
                false,
                'Convite comum, sem link estranho e sem pressa.',
              ),
              scam(
                'gift-cards',
                'Diretoria',
                'Preciso que você compre 5 cartões-presente agora e me mande os códigos. Estou numa reunião e não posso falar.',
                true,
                'Pedido de dinheiro com pressa e sem poder falar é golpe, mesmo com o nome de alguém da empresa.',
              ),
              scam(
                'payslip',
                'Folha de pagamento',
                'Seu holerite de novembro já está disponível. Entre pelo endereço que você já usa.',
                false,
                'O e-mail não pede clique nem dado: manda você ao caminho que já conhece.',
              ),
            ],
          },
          {
            id: 'spot-the-sign',
            title: 'Ache o sinal',
            kind: 'point',
            exercises: [
              exercise(
                'deadline',
                'Qual trecho denuncia o golpe?',
                [
                  ['greeting', 'Olá, tudo bem?'],
                  [
                    'deadline',
                    'Confirme seus dados em até 30 minutos.',
                    true,
                    'Pressa é a ferramenta preferida do golpista: ela tira o tempo de pensar.',
                  ],
                  ['signature', 'Atenciosamente, equipe de atendimento'],
                ],
                { from: 'Seu banco', body: 'Detectamos um acesso incomum à sua conta.' },
              ),
              exercise(
                'link',
                'Qual trecho denuncia o golpe?',
                [
                  ['subject', 'Assunto: atualização de cadastro'],
                  [
                    'link',
                    'Acesse login-empresa.example.net para continuar.',
                    true,
                    'O endereço não é o da empresa. Passe o mouse no link antes de clicar.',
                  ],
                  ['time', 'Enviado às 9h12'],
                ],
                { from: 'Recursos humanos' },
              ),
              exercise(
                'attachment',
                'Qual trecho denuncia o golpe?',
                [
                  ['amount', 'Valor: R$ 1.240,00'],
                  ['vendor', 'Fornecedor: Papelaria Central'],
                  [
                    'file',
                    'Anexo: fatura.pdf.exe',
                    true,
                    'Arquivo que termina em .exe é um programa, não um documento.',
                  ],
                ],
                { from: 'Financeiro', body: 'Segue a fatura do mês para pagamento.' },
              ),
            ],
          },
          {
            id: 'scammer-insists',
            title: 'O golpista insiste',
            kind: 'conversation',
            exercises: [
              exercise(
                'code',
                'O que você responde?',
                [
                  ['give', 'Claro, o código é este.'],
                  [
                    'refuse',
                    'Não passo código. Vou abrir um chamado pelo canal oficial.',
                    true,
                    'O suporte de verdade nunca pede o código que chega no seu celular.',
                  ],
                  ['call', 'Pode me ligar para eu passar por telefone?'],
                ],
                {
                  from: 'Suporte',
                  body: 'Oi! Aqui é do suporte. Preciso do código que chegou no seu celular para terminar a manutenção.',
                },
              ),
              exercise(
                'pressure',
                'O que você responde?',
                [
                  ['give', 'Tudo bem, então eu passo.'],
                  [
                    'hold',
                    'Se a conta for bloqueada, resolvo com o suporte oficial. O código não sai daqui.',
                    true,
                    'Ameaça de bloqueio é pressão. Manter a calma é a melhor defesa.',
                  ],
                  ['email', 'Me manda um e-mail que eu respondo com o código.'],
                ],
                {
                  from: 'Suporte',
                  body: 'Entendo, mas é urgente. Se você não passar, sua conta será bloqueada hoje.',
                },
              ),
              exercise(
                'authority',
                'O que você responde?',
                [
                  ['give', 'Se ele autorizou, eu passo.'],
                  [
                    'confirm',
                    'Vou confirmar com ele diretamente antes de qualquer coisa.',
                    true,
                    'Confirme sempre por outro canal, falando com a pessoa que você conhece.',
                  ],
                  ['print', 'Me mostra a autorização por print.'],
                ],
                { from: 'Suporte', body: 'Seu gestor já autorizou. Ele pediu para você colaborar.' },
              ),
            ],
          },
        ],
      },
      {
        id: 'account',
        title: 'Sua conta',
        icon: 'password',
        lessons: [
          {
            id: 'passwords-and-keys',
            title: 'Senha, 2FA e passkey',
            kind: 'choose',
            exercises: [
              exercise('strong-password', 'Qual senha é mais forte?', [
                ['company-year', 'O nome da empresa com o ano e um símbolo no fim'],
                [
                  'passphrase',
                  'Quatro palavras soltas, sem relação entre si, separadas por hífen',
                  true,
                  'Uma frase longa e aleatória é mais forte e mais fácil de lembrar.',
                ],
                ['short', 'Seis caracteres com letras, números e símbolos'],
              ]),
              exercise('store', 'Onde guardar suas senhas?', [
                [
                  'manager',
                  'Num gerenciador de senhas',
                  true,
                  'O gerenciador cria e guarda uma senha diferente por site.',
                ],
                ['sheet', 'Numa planilha'],
                ['same', 'Use a mesma em todo lugar'],
              ]),
              exercise('second-factor', 'Qual segundo fator resiste melhor a golpe?', [
                ['sms', 'Código por SMS'],
                [
                  'passkey',
                  'Passkey ou chave física',
                  true,
                  'A passkey só funciona no endereço certo, então um site falso não consegue usá-la.',
                ],
                ['question', 'Pergunta secreta'],
              ]),
            ],
          },
          {
            id: 'turn-on-passkey',
            title: 'Ligue a passkey agora',
            kind: 'challenge',
            exercises: [
              exercise('do-it', 'Ligue a passkey na sua conta de trabalho', [['done', 'Fiz', true]], {
                body: 'Abra as configurações de segurança da sua conta, escolha "Criar passkey" e siga os passos no celular ou no computador. Volte aqui quando terminar.',
              }),
            ],
          },
        ],
      },
      {
        id: 'student-data',
        title: 'Dado de aluno',
        icon: 'student',
        lessons: [
          {
            id: 'can-i-send',
            title: 'Pode mandar?',
            kind: 'judge',
            exercises: [
              allowed(
                'personal-email',
                'Mandar a lista de notas de uma turma para o seu e-mail pessoal, para trabalhar de casa.',
                false,
                'Dado de aluno fica nas ferramentas da empresa, nunca em conta pessoal.',
              ),
              allowed(
                'official-report',
                'Compartilhar com a escola, pelo sistema oficial, o relatório que ela mesma pediu.',
                true,
                'Canal oficial e pedido de quem tem direito ao dado: pode.',
              ),
              allowed(
                'open-ai-chat',
                'Colar nomes e notas de alunos num chat de IA aberto para montar um resumo.',
                false,
                'Ferramenta fora das aprovadas pode guardar e reusar o que você cola.',
              ),
            ],
          },
          {
            id: 'school-asks-sheet',
            title: 'A escola pede uma planilha',
            kind: 'conversation',
            exercises: [
              exercise(
                'whatsapp',
                'O que você responde?',
                [
                  ['send', 'Mando agora.'],
                  [
                    'system',
                    'Esses dados ficam no sistema, onde a escola já tem acesso. Posso mostrar onde estão?',
                    true,
                    'Telefone de responsável é dado pessoal. O sistema controla quem vê.',
                  ],
                  ['partial', 'Mando só os nomes, sem os telefones.'],
                ],
                {
                  from: 'Coordenação da escola',
                  body: 'Oi! Você pode mandar por WhatsApp a planilha com o nome e o telefone dos responsáveis?',
                },
              ),
              exercise(
                'just-once',
                'O que você responde?',
                [
                  ['once', 'Tudo bem, só desta vez.'],
                  [
                    'ticket',
                    'Entendo a pressa. Vou abrir um chamado sobre o sistema e aviso assim que estiver normal.',
                    true,
                    'Resolver a causa protege a escola e os alunos.',
                  ],
                  ['email', 'Então mando por e-mail.'],
                ],
                {
                  from: 'Coordenação da escola',
                  body: 'É que o sistema está lento. Não dá para quebrar o galho só desta vez?',
                },
              ),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'leading-conversations',
    title: 'Liderar conversas',
    required: false,
    audience: { kind: 'leaders' },
    units: [
      {
        id: 'feedback',
        title: 'Feedback',
        icon: 'chats-circle',
        lessons: [
          {
            id: 'hard-feedback',
            title: 'Dar um feedback difícil',
            kind: 'conversation',
            exercises: [
              exercise(
                'in-public',
                'O que você responde?',
                [
                  ['dismiss', 'Era só um exemplo, não leve para o lado pessoal.'],
                  [
                    'own-it',
                    'Você tem razão. Vamos falar disso a sós agora?',
                    true,
                    'Reconhecer o erro e levar a conversa para um lugar reservado abre espaço para ouvir.',
                  ],
                  ['same-goal', 'A meta é a mesma para todo mundo.'],
                ],
                { from: 'Pessoa do time', body: 'Achei injusto você falar da minha meta na frente do time.' },
              ),
              exercise(
                'recognition',
                'O que você responde?',
                [
                  ['job', 'Faz parte do trabalho.'],
                  [
                    'listen',
                    'Me conta o que deu mais trabalho. Quero entender e reconhecer isso.',
                    true,
                    'Perguntar antes de responder mostra que o esforço foi visto.',
                  ],
                  ['later', 'Na próxima, eu reconheço.'],
                ],
                { from: 'Pessoa do time', body: 'Eu me esforcei muito nessa entrega e ninguém reconheceu.' },
              ),
            ],
          },
          {
            id: 'useful-feedback',
            title: 'Feedback que ajuda',
            kind: 'choose',
            exercises: [
              exercise('specific', 'Qual feedback ajuda mais?', [
                ['vague', 'Você precisa ser mais proativo.'],
                [
                  'specific',
                  'Na reunião de ontem, você viu o problema e não falou. Da próxima vez, traga na hora.',
                  true,
                  'Fato, momento e próximo passo: a pessoa sabe exatamente o que mudar.',
                ],
                ['praise', 'Está tudo ótimo, continue assim.'],
              ]),
            ],
          },
        ],
      },
    ],
  },
]
