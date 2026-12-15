import { danger, s, safe, z } from '../build.js'
import type { Org } from '../org.js'
import type { LessonContent } from '../types.js'

export function accountLessons(org: Org): LessonContent[] {
  const ours = `@${org.domain}`
  const techLookalike = org.lookalike.hyphen('tecnologia')
  const typo = org.lookalike.typo()
  const otherTld = org.lookalike.otherTld()

  return [
    {
      key: 'account-password',
      questions: [
        {
          id: 'frase-longa',
          kind: 'choice',
          prompt: 'Qual destas senhas é mais difícil de adivinhar?',
          options: ['P@s#9k', 'Senha2026!', 'panela verde dança no quintal'],
          answer: 2,
          clues: [
            safe(
              1,
              'Uma frase longa, com palavras que não combinam, é fácil de lembrar e difícil de adivinhar.',
            ),
            danger(2, 'Um computador descobre uma senha curta em pouco tempo, mesmo cheia de símbolos.'),
            danger(3, 'Palavra comum com o ano é um dos primeiros palpites de quem tenta invadir.'),
          ],
          hint: {
            ask: 'Símbolo não deixa a senha mais forte?',
            reply: [
              'Ajuda um pouco. Mas o que mais pesa é o tamanho. Quanto mais longa, mais difícil de descobrir.',
              'Uma frase com 4 ou 5 palavras soltas já é bem forte, e você não esquece.',
            ],
          },
        },
        {
          id: 'uma-por-site',
          kind: 'choice',
          prompt:
            'Você usa a mesma senha no e-mail do trabalho e numa loja online. A loja vaza as senhas dos clientes. O que pode acontecer?',
          options: [
            'Quem pegou a senha pode usar ela no seu e-mail do trabalho',
            'Nada, porque o vazamento aconteceu só na loja online',
            'A loja troca a minha senha em todos os outros sites',
          ],
          answer: 0,
          clues: [
            danger(
              1,
              'Senha vazada é testada em muitos outros sites. Se ela se repete, uma chave abre várias portas.',
            ),
            safe(2, 'Uma senha para cada lugar: se um site vazar, o resto continua fechado.'),
          ],
          hint: {
            ask: 'Mas eu nunca vou lembrar de tantas senhas.',
            reply: [
              'Não precisa decorar todas. Existe um programa que guarda as senhas para você: o gerenciador de senhas.',
            ],
          },
        },
        {
          id: 'onde-guardar',
          kind: 'choice',
          prompt: 'Você tem uma senha diferente para cada site. Onde guardar todas sem esquecer?',
          options: [
            'Num papel colado embaixo do teclado do trabalho',
            'Numa planilha no computador chamada senhas',
            'Não guardo: uso uma senha só e mudo o número do final',
            'Num gerenciador de senhas com uma senha principal forte',
          ],
          answer: 3,
          clues: [
            safe(
              1,
              'O gerenciador de senhas guarda tudo trancado e ainda cria senhas fortes. Você só decora uma: a principal.',
            ),
            danger(2, 'Papel e planilha ficam à vista de quem achar.'),
            danger(
              3,
              'Mudar só o número do final é fácil de adivinhar. Quem descobre uma senha testa a próxima.',
            ),
          ],
          hint: {
            ask: 'O que é um gerenciador de senhas?',
            reply: [
              'É um programa, no computador e no celular, que guarda suas senhas num cofre trancado.',
              'Você decora só a senha do cofre. Ele lembra o resto e preenche para você.',
            ],
          },
        },
        {
          id: 'expira-hoje',
          kind: 'judge',
          prompt: 'Chegou um aviso sobre a sua senha. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Tecnologia ${org.name}`,
            fromAddress: s(`suporte@${techLookalike}`, 1),
            avatarColor: '#5b6bd6',
            time: '08:14',
            subject: 'Sua senha expira hoje',
            body: [
              [
                'Sua senha vence ',
                s('às 17h de hoje', 2),
                '. Para não perder o acesso, troque agora pelo link abaixo ',
                s('e confirme a senha atual', 3),
                '.',
              ],
            ],
            button: { label: 'Trocar senha', url: `https://${techLookalike}/trocar-senha` },
          },
          answer: 'risky',
          clues: [
            danger(1, `O endereço é ${techLookalike}. O nosso termina em ${ours}.`),
            danger(2, 'Prazo de poucas horas, para você agir sem conferir.'),
            danger(3, 'Quem pede a sua senha atual por um link quer roubar essa senha.'),
          ],
          hint: {
            ask: 'Trocar a senha não é uma coisa boa?',
            reply: [
              'É sim. O problema é por onde. Troque sempre no sistema que você já usa, digitando o endereço, nunca por um link que chegou por e-mail.',
            ],
          },
        },
        {
          id: 'cobrir-tarefa',
          kind: 'spot',
          prompt:
            'O Caio é do seu time e o endereço é nosso. Mesmo assim, ele faz 2 pedidos que você não deve aceitar. Toque nas 2 pistas.',
          card: {
            channel: 'email',
            fromName: 'Caio Mendes',
            fromAddress: z('sender', org.address('caio.mendes')),
            time: '17:05',
            subject: z('subject', 'Amanhã eu cubro você'),
            body: [
              [
                z('greeting', 'Oi! Amanhã eu cuido dos seus pedidos enquanto você está no treinamento.'),
                ' ',
                z('password', 'Me passa sua senha do sistema?', 1),
                ' Se for mais fácil, ',
                z('note', 'deixa anotada num papel colado no monitor', 2),
                '.',
              ],
              [z('thanks', 'Valeu!')],
            ],
          },
          answer: ['password', 'note'],
          clues: [
            danger(
              1,
              'Senha não se empresta, nem para colega de confiança. Tudo o que for feito com ela fica no seu nome.',
            ),
            danger(2, 'Senha em papel colado fica à vista de quem passar pela mesa.'),
            safe(
              3,
              'Para cobrir uma tarefa, o colega pede ao time de tecnologia um acesso próprio. Assim cada um entra com a sua senha.',
            ),
          ],
          hint: {
            ask: 'Se é o Caio de verdade, qual é o problema?',
            reply: [
              'Mesmo que seja o Caio de verdade, o pedido está errado: senha é pessoal, até entre colegas.',
              'Procure o que ele pede para você fazer com a sua senha.',
            ],
          },
        },
        {
          id: 'dica-da-ti',
          kind: 'judge',
          prompt: 'Um e-mail do time de tecnologia sobre senhas. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Tecnologia ${org.name}`,
            fromAddress: s(org.address('tecnologia'), 1),
            time: '10:02',
            subject: 'Dica da semana: senha em frase',
            body: [
              'Uma frase longa é mais forte que uma senha curta cheia de símbolos. Que tal usar uma na próxima vez que o sistema pedir a troca?',
              [s('Lembrete: o time de tecnologia nunca pede sua senha, por nenhum canal.', 2)],
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, `O endereço termina em ${ours}, o nosso.`),
            safe(2, 'Ele não pede nada. Pelo contrário: lembra que o time de tecnologia nunca pede senha.'),
            safe(3, 'Não tem link, anexo nem prazo. É só uma dica.'),
          ],
          hint: {
            ask: 'Todo e-mail sobre senha é golpe?',
            reply: [
              'Não. Desconfie quando ele pede a senha, tem pressa ou manda clicar num link. Um aviso que só orienta é normal.',
            ],
          },
        },
      ],
    },
    {
      key: 'account-2fa',
      questions: [
        {
          id: 'ultima-porta',
          kind: 'choice',
          prompt:
            'Um golpista descobriu sua senha. Mas sua conta tem os 2 fatores ativados: além da senha, ela pede um código que chega no seu celular. O que acontece quando ele tenta entrar?',
          options: [
            'Ele entra na hora, porque a senha certa já basta',
            'Ele ainda precisa do código que chega só para você',
            'A conta se apaga sozinha para se proteger dele',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'Com 2 fatores, a senha sozinha não abre a conta. Falta o código que chega no seu celular, por SMS ou num app autenticador, um aplicativo que mostra um código novo a cada 30 segundos.',
            ),
            danger(2, 'Por isso o golpista tenta pegar o código com você. Ele é a última porta.'),
          ],
          hint: {
            ask: 'O que são esses 2 fatores?',
            reply: [
              'São duas provas de que é você: a senha, que você sabe, e um código, que aparece no seu celular.',
              'Sem as duas juntas, ninguém entra.',
            ],
          },
        },
        {
          id: 'codigo-que-voce-pediu',
          kind: 'judge',
          prompt: 'Você acabou de entrar na NuvemBox pelo computador e chegou este SMS. Golpe ou seguro?',
          card: {
            channel: 'sms',
            contactName: 'NuvemBox',
            messages: [
              {
                from: 'them',
                text: [
                  'NuvemBox: ',
                  s('seu código de acesso é 482 913', 1),
                  '. ',
                  s('Não passe este código para ninguém.', 2),
                ],
                time: '09:12',
              },
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, 'O código chegou logo depois que você tentou entrar. Foi você quem pediu.'),
            safe(2, 'A mensagem não pede nada. Ainda avisa para não passar o código.'),
            safe(3, 'Digite o código só na tela que você mesmo abriu.'),
          ],
          hint: {
            ask: 'Todo SMS com código é suspeito?',
            reply: [
              'Não. A pergunta é: foi você que pediu agora?',
              'Desconfie do código que chega sem você pedir, ou de quem pede para você repassar.',
            ],
          },
        },
        {
          id: 'aprovar-de-madrugada',
          kind: 'choice',
          prompt:
            'São 2h da manhã. Seu celular mostra pela quinta vez: "Aprovar acesso à sua conta?". Você não está tentando entrar em nada. O que fazer?',
          options: [
            'Recusar, trocar a senha e avisar a segurança',
            'Aprovar uma vez, só para as notificações pararem',
            'Ignorar e resolver isso amanhã, com calma',
          ],
          answer: 0,
          clues: [
            danger(
              1,
              'Pedido de aprovação que você não começou quer dizer que alguém tem a sua senha e está tentando entrar.',
            ),
            danger(
              2,
              'Repetir de madrugada é de propósito. O golpista espera que você aprove só para poder dormir.',
            ),
            safe(3, 'Recusar segura a porta. Trocar a senha e avisar a segurança fecha de vez.'),
          ],
          hint: {
            ask: 'Se eu só ignorar, não resolve?',
            reply: [
              'A porta continua fechada, mas a pessoa ainda tem a sua senha e vai continuar tentando.',
              'Pense no que resolve o problema de vez.',
            ],
          },
        },
        {
          id: 'codigo-do-caio',
          kind: 'judge',
          prompt: 'Uma mensagem no WhatsApp. Golpe ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Caio Mendes',
            contactDetail: '+55 11 90000-7315',
            notice: s('Este número não está nos seus contatos', 1),
            messages: [
              { from: 'them', text: 'Oi, é o Caio! Tô com celular novo.', time: '21:40' },
              {
                from: 'them',
                text: [
                  'Mandaram um código pro seu número por engano. ',
                  s('É de 6 números, me passa?', 2),
                  ' ',
                  s('Preciso rapidinho.', 3),
                ],
                time: '21:41',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Número fora dos seus contatos, usando o nome de um colega.'),
            danger(
              2,
              'O código chegou no seu celular porque alguém está tentando entrar na sua conta. Não é engano.',
            ),
            danger(3, 'Pressa, para você não parar e conferir.'),
          ],
          hint: {
            ask: 'E se for mesmo o Caio com celular novo?',
            reply: [
              'Mesmo assim, o código que chega para você é seu. Se quiser ajudar, fale com o Caio pelo número antigo ou ao vivo.',
            ],
          },
        },
        {
          id: 'seguranca-pede-codigo',
          kind: 'chat',
          prompt: 'Chegou esta mensagem. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Segurança NuvemBox',
            contactDetail: '+55 11 90000-1186',
            notice: 'Este número não está nos seus contatos',
            messages: [
              { from: 'them', text: 'Olá! Vimos um acesso suspeito na sua conta NuvemBox.', time: '09:05' },
              {
                from: 'them',
                text: [
                  'Para bloquear o acesso, ',
                  s('informe o código que acabamos de enviar por SMS', 1),
                  '.',
                ],
                time: '09:05',
              },
            ],
          },
          options: [
            'Claro, aqui está: 482 913. Me avisa quando resolver.',
            'Me liga, que eu prefiro passar o código por telefone.',
            'Não passo código. Vou conferir a conta pelo app de sempre.',
          ],
          answer: 2,
          clues: [
            danger(
              1,
              'Ninguém de verdade pede o seu código de 2 fatores. Nem a empresa do serviço, nem o time de tecnologia.',
            ),
            danger(
              2,
              'O "acesso suspeito" é a isca. Quem pediu o código foi o golpista, e ele precisa que você repasse.',
            ),
            safe(
              3,
              'Para conferir, abra o app ou o site do serviço do jeito de sempre, sem usar a mensagem.',
            ),
          ],
          hint: {
            ask: 'Mas eles querem me proteger, não?',
            reply: [
              'Pense: para que alguém precisaria do código que chegou no seu celular?',
              'Quem tem o código entra na sua conta.',
            ],
          },
        },
        {
          id: 'vale-ligar',
          kind: 'choice',
          prompt: 'Ativar os 2 fatores dá um pouco mais de trabalho na hora de entrar. Vale a pena?',
          options: [
            'Não, uma senha forte e longa já protege a conta sozinha',
            'Só na conta do banco, que é onde está o meu dinheiro',
            'Sim, em toda conta: se a senha vazar, ela continua fechada',
          ],
          answer: 2,
          clues: [
            safe(1, 'Leva alguns segundos a mais e segura a conta mesmo quando a senha vaza.'),
            danger(2, 'Senha forte também vaza, por exemplo quando um site é invadido.'),
            safe(3, 'E-mail do trabalho, sistemas da empresa e redes sociais também merecem os 2 fatores.'),
          ],
          hint: {
            ask: 'Qual é melhor: SMS ou app autenticador?',
            reply: [
              'Os dois ajudam muito. O app autenticador é um pouco mais seguro, mas qualquer um é melhor que nenhum.',
            ],
          },
        },
      ],
    },
    {
      key: 'account-it',
      questions: [
        {
          id: 'otavio-numero-novo',
          kind: 'chat',
          prompt: 'Alguém do time de tecnologia te chamou no WhatsApp. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Otávio Reis Tecnologia',
            contactDetail: '+55 11 90000-2207',
            notice: s('Este número não está nos seus contatos', 1),
            messages: [
              { from: 'them', text: 'Oi, aqui é o Otávio, do time de tecnologia.', time: '14:02' },
              {
                from: 'them',
                text: [
                  'Sua conta vai ser bloqueada ',
                  s('em 30 minutos', 2),
                  ' por uma falha de segurança. ',
                  s('Preciso da sua senha para liberar.', 3),
                ],
                time: '14:02',
              },
            ],
          },
          options: [
            'O time de tecnologia não pede senha. Vou confirmar.',
            'Ok, te passo agora para a minha conta não bloquear.',
            'Prefiro mandar a senha por e-mail, que é mais seguro.',
          ],
          answer: 0,
          clues: [
            danger(1, 'Número fora dos seus contatos, usando o nome de alguém do time de tecnologia.'),
            danger(2, 'Ameaça de bloqueio com prazo curto: pressa é pista.'),
            danger(
              3,
              'O time de tecnologia nunca pede sua senha. Nem por WhatsApp, nem por e-mail, nem por telefone.',
            ),
          ],
          hint: {
            ask: 'E se for mesmo o Otávio?',
            reply: [
              'Se for ele, vai entender que você quer confirmar. Use o canal de chamados que você já conhece.',
              'Senha não se passa para ninguém, nem para o time de tecnologia.',
            ],
          },
        },
        {
          id: 'programa-remoto',
          kind: 'judge',
          prompt: 'Um e-mail do suporte. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Time de Tecnologia',
            fromAddress: s(`suporte@${techLookalike}`, 1),
            avatarColor: '#c0563b',
            time: '08:31',
            subject: 'Instale a ferramenta de suporte hoje',
            body: [
              [
                'Para manter seu computador seguro, ',
                s('instale o programa de acesso remoto que está no anexo', 2),
                '. ',
                s('Sem ele, seu acesso será bloqueado amanhã.', 3),
              ],
            ],
            attachment: s('suporte_remoto.exe', 4),
          },
          answer: 'risky',
          clues: [
            danger(1, `O endereço é ${techLookalike}, não termina em ${ours}.`),
            danger(
              2,
              'Programa de acesso remoto deixa outra pessoa mexer no seu computador. Só instale com o time de tecnologia que você conhece, por chamado.',
            ),
            danger(3, 'Ameaça de bloqueio, para você instalar sem perguntar.'),
            danger(4, 'Arquivo .exe é um programa. Não abra um anexo assim.'),
          ],
          hint: {
            ask: 'O que é um programa de acesso remoto?',
            reply: [
              'É um programa que deixa alguém ver e controlar seu computador de longe.',
              'Na mão errada, a pessoa vê tudo o que você faz, inclusive as senhas que você digita.',
            ],
          },
        },
        {
          id: 'chamado-de-sempre',
          kind: 'judge',
          prompt:
            'Você avisou o Otávio, do time de tecnologia, que a impressora parou. Ele respondeu. Golpe ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: s('Otávio Reis (Tecnologia)', 1),
            messages: [
              { from: 'me', text: 'Otávio, a impressora do segundo andar parou de novo.', time: '10:12' },
              {
                from: 'them',
                text: ['Oi! ', s('Abre um chamado no canal de sempre', 2), ', que eu passo aí hoje à tarde.'],
                time: '10:15',
              },
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, 'O contato está salvo no seu celular, e foi você quem começou a conversa.'),
            safe(2, 'Ele pede para usar o canal de sempre e não pede senha, código nem programa.'),
          ],
          hint: {
            ask: 'Toda mensagem do time de tecnologia é suspeita?',
            reply: [
              'Não. Desconfie quando pedem senha, código ou para instalar algo. Pedir um chamado pelo canal de sempre é o normal.',
            ],
          },
        },
        {
          id: 'suporte-pede-codigo',
          kind: 'spot',
          prompt: 'O "Time de Tecnologia" mandou isso. Toque nas 2 pistas.',
          card: {
            channel: 'whatsapp',
            contactName: 'Time de Tecnologia',
            contactDetail: '+55 11 90000-6640',
            notice: z('notice', 'Este número não está nos seus contatos', 1),
            messages: [
              {
                from: 'them',
                text: [z('greeting', 'Bom dia! Hoje é dia de atualização dos sistemas.')],
                time: '08:02',
              },
              {
                from: 'them',
                text: [
                  'Para sua conta não sair do ar, ',
                  z('code', 'me diga o código de 6 números do seu app autenticador', 2),
                  '.',
                ],
                time: '08:03',
              },
              {
                from: 'them',
                text: [
                  z('schedule', 'Qualquer dúvida, estou por aqui.'),
                  ' ',
                  z('thanks', 'Obrigado pela colaboração!'),
                ],
                time: '08:03',
              },
            ],
          },
          answer: ['notice', 'code'],
          clues: [
            danger(
              1,
              'Este número não está nos seus contatos. Qualquer pessoa pode se chamar Time de Tecnologia.',
            ),
            danger(
              2,
              'O código do app autenticador é a última porta da sua conta. O time de tecnologia de verdade nunca pede.',
            ),
          ],
          hint: {
            ask: 'Onde eu procuro?',
            reply: ['Uma pista está em quem mandou. A outra está no que ele pede para você fazer.'],
          },
        },
        {
          id: 'instalar-agora',
          kind: 'chat',
          prompt: 'Outra mensagem, de um número que você não conhece. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: '+55 11 90000-3158',
            notice: s('Este número não está nos seus contatos', 1),
            messages: [
              {
                from: 'them',
                text: ['Oi, sou o Otávio, do time de tecnologia. ', s('Seu computador está com vírus.', 3)],
                time: '16:20',
              },
              {
                from: 'them',
                text: [
                  'Baixe o programa que vou te mandar e ',
                  s('me passe o número que aparecer na tela', 2),
                  ', para eu resolver daqui.',
                ],
                time: '16:21',
              },
            ],
          },
          options: [
            'Baixo agora e te passo o número que aparecer.',
            'Pode ser depois do almoço? Agora não consigo.',
            'Não instalo nada sem falar com o time de tecnologia.',
          ],
          answer: 2,
          clues: [
            danger(1, 'Número desconhecido usando o nome de alguém do time de tecnologia.'),
            danger(2, 'O número que aparece na tela deixa a pessoa controlar o seu computador de longe.'),
            danger(3, '"Está com vírus" é um susto para você agir rápido.'),
            safe(
              4,
              'Pedido do time de tecnologia de verdade chega pelo canal de chamados, e você pode confirmar por lá.',
            ),
          ],
          hint: {
            ask: 'E se meu computador estiver mesmo com vírus?',
            reply: [
              'Então abra um chamado pelo canal de sempre. O time de tecnologia de verdade resolve por lá, sem pressa e sem link no WhatsApp.',
            ],
          },
        },
        {
          id: 'pedido-normal',
          kind: 'choice',
          prompt: 'Qual destes pedidos o time de tecnologia de verdade pode fazer?',
          options: [
            'Me passa sua senha para eu testar',
            'Me diga o código do seu app autenticador',
            'Instale este programa que mandei pelo WhatsApp',
            'Abra um chamado no canal de sempre',
          ],
          answer: 3,
          clues: [
            safe(
              1,
              'Abrir chamado pelo canal de sempre é o caminho normal. Fica registrado e você sabe com quem está falando.',
            ),
            danger(
              2,
              'Senha, código de 2 fatores e programa enviado por mensagem: o time de tecnologia de verdade nunca pede nenhum dos três.',
            ),
          ],
          hint: {
            ask: 'O time de tecnologia não precisa da minha senha para resolver as coisas?',
            reply: [
              'Não. O time de tecnologia tem as próprias ferramentas e acessos. Ele nunca precisa da sua senha.',
            ],
          },
        },
      ],
    },
    {
      key: 'account-challenge',
      questions: [
        {
          id: 'caixa-mista',
          kind: 'challenge',
          prompt: 'Marque todos os golpes. Tem e-mail, SMS e WhatsApp misturados.',
          items: [
            {
              id: 'senha-expira',
              channel: 'email',
              from: `Tecnologia ${org.name}`,
              detail: `suporte@${typo}`,
              subject: 'Sua senha expira em 1 hora',
              preview: 'Troque pelo link e confirme a senha atual.',
              scam: true,
              clue: 1,
            },
            {
              id: 'planilha',
              channel: 'email',
              from: 'Helena Prado',
              detail: org.address('helena.prado'),
              subject: 'Planilha do projeto',
              preview: 'Atualizei a planilha na pasta do time. Olha quando puder.',
              scam: false,
              clue: 2,
            },
            {
              id: 'codigo-ti',
              channel: 'whatsapp',
              from: 'Otávio Reis',
              detail: '+55 11 90000-4821, fora dos contatos',
              preview: 'Me passa o código do seu app autenticador para eu liberar sua conta.',
              scam: true,
              clue: 3,
            },
            {
              id: 'conta-bloqueada',
              channel: 'sms',
              from: 'NuvemBox',
              detail: '+55 11 90000-9024',
              preview: 'Sua conta será bloqueada hoje. Confirme sua senha em nuvembox-conta.top',
              scam: true,
              clue: 4,
            },
            {
              id: 'chamado-resolvido',
              channel: 'whatsapp',
              from: 'Otávio Reis (Tecnologia)',
              detail: 'Nos seus contatos',
              preview:
                'Seu chamado da impressora foi resolvido. Se voltar a falhar, abre outro no canal de sempre.',
              scam: false,
              clue: 5,
            },
          ],
          clues: [
            danger(1, `Senha: endereço com letra trocada (${typo}), pressa e pedido da senha atual.`),
            safe(2, 'Planilha: colega, endereço nosso e nada de senha ou pressa.'),
            danger(
              3,
              'Código: número desconhecido pedindo o código de 2 fatores. O time de tecnologia nunca pede.',
            ),
            danger(4, 'Bloqueio: ameaça, prazo e pedido de senha num site estranho.'),
            safe(5, 'Chamado: contato salvo, só avisa e indica o canal de sempre.'),
          ],
          hint: {
            ask: 'Por onde eu começo?',
            reply: [
              'Para cada mensagem, veja quem mandou e o que ela pede. Senha, código ou programa são as pistas mais fortes.',
              'Pode haver mais de um golpe e mais de uma mensagem segura.',
            ],
          },
        },
        {
          id: 'acesso-novo',
          kind: 'spot',
          prompt: 'Este e-mail tem 2 pistas. Toque nas duas.',
          card: {
            channel: 'email',
            fromName: `Segurança ${org.name}`,
            fromAddress: z('sender', `seguranca@${otherTld}`, 1),
            time: '07:48',
            subject: z('subject', 'Novo acesso à sua conta'),
            body: [
              ['Vimos um acesso à sua conta às 03:12, de outra cidade.'],
              [z('ask', 'Para bloquear, responda este e-mail com sua senha e o código de 2 fatores.', 2)],
              [z('sign', 'Time de Segurança')],
            ],
          },
          answer: ['sender', 'ask'],
          clues: [
            danger(1, `O endereço termina em ${otherTld}. O nosso é ${org.domain}, até o último ponto.`),
            danger(
              2,
              'Para bloquear um acesso, ninguém precisa da sua senha nem do seu código. Quem pede isso quer entrar.',
            ),
          ],
          hint: {
            ask: 'Mas um acesso de outra cidade não é preocupante?',
            reply: [
              'Seria, se fosse verdade. É justamente o susto que faz a pessoa responder sem pensar.',
              'Olhe quem mandou e o que ele pede.',
            ],
          },
        },
        {
          id: 'aviso-dos-2-fatores',
          kind: 'judge',
          prompt: 'Um aviso do time de tecnologia sobre os 2 fatores. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Tecnologia ${org.name}`,
            fromAddress: s(org.address('tecnologia'), 1),
            time: '15:10',
            subject: 'Na segunda, os 2 fatores ficam obrigatórios',
            body: [
              [
                'A partir de segunda, o e-mail vai pedir um código além da senha. ',
                s(
                  'No seu próximo acesso, a própria tela de entrada mostra como cadastrar o app autenticador.',
                  2,
                ),
              ],
              [
                s(
                  'Não responda este e-mail e não passe seu código para ninguém, nem para o time de tecnologia.',
                  3,
                ),
              ],
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, `O endereço termina em ${ours}.`),
            safe(2, 'Não tem link. O cadastro acontece na tela de entrada que você já usa.'),
            safe(3, 'Não pede senha nem código. E ainda avisa para não passar o código.'),
          ],
          hint: {
            ask: 'Fala de código e de senha. Não é golpe?',
            reply: [
              'Falar do assunto não é o problema. Veja se ele pede alguma coisa: senha, código, clique ou pressa.',
            ],
          },
        },
        {
          id: 'codigo-por-engano',
          kind: 'chat',
          prompt: 'Chegaram estes SMS. O que você responde?',
          card: {
            channel: 'sms',
            contactName: '+55 11 90000-5512',
            messages: [
              {
                from: 'them',
                text: [
                  'Telvora Telecom: código 731 204 para ',
                  s('ativar seu número em um novo chip', 1),
                  '.',
                ],
                time: '19:40',
              },
              {
                from: 'them',
                text: ['Enviamos esse código por engano. ', s('Responda com ele para cancelar a troca.', 2)],
                time: '19:42',
              },
            ],
          },
          options: [
            'Respondo com o código, para cancelar a troca.',
            'Não respondo. Ligo no número do site da Telvora.',
            'Respondo perguntando quem está falando.',
          ],
          answer: 1,
          clues: [
            danger(
              1,
              'Esse código passa o seu número para outro chip. Com ele, a pessoa recebe seus SMS, inclusive os códigos de 2 fatores.',
            ),
            danger(
              2,
              '"Por engano" e "responda para cancelar" são truques. Para cancelar, ninguém precisa do seu código.',
            ),
            safe(3, 'Na dúvida, ligue para a operadora pelo número do site ou do app oficial.'),
          ],
          hint: {
            ask: 'Se foi engano, não devo ajudar a cancelar?',
            reply: [
              'Quem cancela de verdade não precisa do código que chegou para você.',
              'Responder com o código já é entregar o código.',
            ],
          },
        },
        {
          id: 'ja-digitei',
          kind: 'choice',
          prompt: 'Você digitou sua senha num site falso há 5 minutos. O que fazer agora?',
          options: [
            'Apagar o e-mail falso para ninguém ver que eu caí',
            'Esperar uns dias para ver se algo estranho acontece na conta',
            'Trocar a senha pelo caminho de sempre e avisar a segurança',
          ],
          answer: 2,
          clues: [
            safe(
              1,
              'Trocar a senha rápido tira a chave da mão do golpista. Se usava a mesma senha em outro lugar, troque lá também.',
            ),
            safe(2, 'Avisar a segurança protege a sua conta e a de quem recebeu o mesmo golpe.'),
            danger(
              3,
              'Esconder ou esperar dá tempo para o golpista usar a senha. Errar acontece com todo mundo.',
            ),
          ],
          hint: {
            ask: 'Vou levar bronca se contar?',
            reply: ['Não. Quem avisa rápido ajuda muito. O problema não é cair, é esconder.'],
          },
        },
      ],
    },
    {
      key: 'account-trophy',
      questions: [
        {
          id: 'arquivos-apagados',
          kind: 'judge',
          prompt: 'Um e-mail sobre a sua conta na nuvem. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'NuvemBox',
            fromAddress: 'avisos@nuvembox-conta.top',
            avatarColor: '#2f9e8f',
            time: '18:55',
            subject: 'Seus arquivos serão apagados hoje',
            body: [
              [
                'Vimos um acesso suspeito. ',
                s('Em até 1 hora', 2),
                ', entre ',
                s('com sua senha e o código de 2 fatores', 3),
                ' para não perder seus arquivos.',
              ],
            ],
            button: { label: 'Proteger minha conta', url: s('https://nuvembox-conta.top/entrar', 1) },
          },
          answer: 'risky',
          clues: [
            danger(
              1,
              'O botão leva para nuvembox-conta.top. Pelo link, não dá para saber se esse site é mesmo da NuvemBox.',
            ),
            danger(2, 'Prazo de 1 hora e ameaça de perder tudo: pressa.'),
            danger(
              3,
              'Pede senha e código juntos numa página aberta pelo e-mail. É assim que roubam a conta mesmo com 2 fatores.',
            ),
            safe(4, 'Na dúvida, abra o app ou o site do serviço do jeito de sempre e confira por lá.'),
          ],
          hint: {
            ask: 'Os 2 fatores não me protegem aqui?',
            reply: [
              'Protegem, desde que o código fique com você. Se você digita o código numa página falsa, o golpista usa na hora.',
            ],
          },
        },
        {
          id: 'chefe-numero-novo',
          kind: 'chat',
          prompt: 'Mensagem no WhatsApp. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Marina Duarte',
            contactDetail: '+55 11 90000-8842',
            notice: s('Este número não está nos seus contatos', 1),
            messages: [
              { from: 'them', text: 'Oi, é a Marina. Troquei de número, salva esse.', time: '11:20' },
              {
                from: 'them',
                text: [
                  'Estou numa reunião e ',
                  s('não posso falar', 2),
                  '. ',
                  s('Preciso que você pague um fornecedor agora.', 2),
                  ' Te mando os dados.',
                ],
                time: '11:21',
              },
            ],
          },
          options: [
            'Antes, vou te ligar no número antigo',
            'Pode mandar os dados que eu pago agora',
            'Pago e depois te peço o comprovante',
          ],
          answer: 0,
          clues: [
            danger(1, 'Número novo, fora dos seus contatos, com o nome da sua liderança.'),
            danger(2, 'Pagamento com pressa e sem poder falar: o golpe junta as duas coisas.'),
            safe(3, 'Confirmar pelo número antigo ou ao vivo leva um minuto e desmonta o golpe.'),
          ],
          hint: {
            ask: 'E se ela ficar chateada por eu desconfiar?',
            reply: [
              'Quem pede um pagamento entende que você confirme. Se for ela, a ligação resolve rápido.',
            ],
          },
        },
        {
          id: 'codigo-ao-atendente',
          kind: 'spot',
          prompt: 'Toque na frase que entrega o golpe neste SMS.',
          card: {
            channel: 'sms',
            contactName: 'Banco Ipê',
            messages: [
              {
                from: 'them',
                text: [
                  z('purchase', 'Banco Ipê: compra de R$ 1.290 aprovada no seu cartão.'),
                  ' ',
                  z(
                    'ask',
                    'Se não foi você, um atendente vai ligar. Informe a ele o código abaixo para cancelar.',
                    1,
                  ),
                ],
                time: '20:14',
              },
              {
                from: 'them',
                text: [z('code', 'Código: 731 204.'), ' ', z('thanks', 'Obrigado por ser nosso cliente.')],
                time: '20:14',
              },
            ],
          },
          answer: ['ask'],
          clues: [
            danger(
              1,
              'Banco de verdade nunca pede para você passar um código a um atendente. O código é só seu.',
            ),
            safe(
              2,
              'A compra pode até ser real. Confira pelo app do banco ou ligando para o número do verso do cartão.',
            ),
          ],
          hint: {
            ask: 'O código não é do banco mesmo?',
            reply: ['Pode ser. A pergunta é: para quem o SMS manda você entregar esse código?'],
          },
        },
        {
          id: 'resumo-do-bait',
          kind: 'choice',
          prompt: 'Para fechar a trilha: qual frase resume tudo?',
          options: [
            'Se o nome e a logo estão certos, pode confiar no que pedem',
            'Golpe só chega por e-mail, então no celular estou seguro',
            'Na pressa, confira por outro canal e nunca passe senha ou código',
            'Se eu cair num golpe, é melhor não contar para ninguém',
          ],
          answer: 2,
          clues: [
            safe(
              1,
              'Pressa é pista. Confirmar por um caminho que você já conhece desmonta quase todo golpe.',
            ),
            safe(
              2,
              'Senha e código são só seus. Nem o time de tecnologia, nem a liderança, nem o banco precisam deles.',
            ),
            danger(3, 'Nome e logo qualquer um copia. E golpe chega por e-mail, WhatsApp, SMS e ligação.'),
            safe(4, 'Se cair, avise logo. Contar ajuda você e o time todo.'),
          ],
          hint: {
            ask: 'Qual era a ideia principal?',
            reply: [
              'Em todas as unidades, o golpe teve a mesma cara: alguém com pressa pedindo algo seu. O que você faz nessa hora?',
            ],
          },
        },
      ],
    },
  ]
}
