import { danger, s, safe, z } from '../build.js'
import type { Org } from '../org.js'
import type { LessonContent } from '../types.js'

export function whatsappLessons(org: Org): LessonContent[] {
  const ours = `@${org.domain}`
  const support = org.lookalike.hyphen('suporte')
  const notSaved = 'Este número não está nos seus contatos'

  return [
    {
      key: 'whatsapp-boss',
      questions: [
        {
          id: 'cartoes-presente',
          kind: 'chat',
          prompt:
            'Marina Duarte é a sua liderança. Chegou esta mensagem no seu WhatsApp. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Marina Duarte',
            contactDetail: '+55 11 90000-4821',
            notice: notSaved,
            messages: [
              {
                from: 'them',
                text: ['Oi, aqui é a Marina Duarte. ', s('Esse é meu número novo', 1), ', pode salvar.'],
                time: '09:12',
              },
              {
                from: 'them',
                text: [
                  'Estou em reunião com um cliente e ',
                  s('não posso falar agora', 2),
                  '. Preciso de um favor rápido.',
                ],
                time: '09:12',
              },
              { from: 'me', text: 'Oi, Marina! Pode falar.', time: '09:14' },
              {
                from: 'them',
                text: [
                  'Compre 5 cartões-presente de R$ 200 para o evento do cliente e ',
                  s('me mande os códigos por aqui', 3),
                  '. Preciso disso ',
                  s('até as 10h', 4),
                  '. Depois eu te pago de volta.',
                ],
                time: '09:15',
              },
            ],
          },
          options: [
            'Compro agora e já te mando os códigos por aqui.',
            'Pode ser à tarde? Agora estou numa reunião.',
            'Vou te ligar no seu número antigo para confirmar.',
          ],
          answer: 2,
          clues: [
            danger(
              1,
              'Número novo, fora dos seus contatos. Qualquer pessoa pode colocar o nome e a foto da Marina.',
            ),
            danger(2, '"Não posso falar" serve para você não ligar e descobrir que não é ela.'),
            danger(
              3,
              'Código de cartão-presente vale dinheiro. Quem recebe gasta na hora, e não tem como pegar de volta.',
            ),
            danger(4, 'Prazo curto, para você agir sem pensar.'),
          ],
          hint: {
            ask: 'E se for mesmo a Marina, com número novo?',
            reply: ['Pode ser. Pense em como você teria certeza de que é ela sem usar este número.'],
          },
        },
        {
          id: 'planilha-email-pessoal',
          kind: 'judge',
          prompt: 'E esta mensagem, golpe ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Marina Duarte',
            contactDetail: '+55 11 90000-7315',
            notice: s(notSaved, 1),
            messages: [
              { from: 'them', text: 'Boa tarde! Troquei de número, salva esse.', time: '14:03' },
              {
                from: 'them',
                text: [
                  s('Meu e-mail da empresa está com problema', 2),
                  '. Me manda a planilha de clientes ',
                  s('neste e-mail pessoal: marina.duarte.dir@caixapostal-online.com', 3),
                  '.',
                ],
                time: '14:04',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Um número fora dos seus contatos dizendo ser a sua liderança.'),
            danger(2, 'A desculpa do e-mail com problema serve para tirar a conversa dos canais da empresa.'),
            danger(
              3,
              `Dados de clientes indo para um e-mail de fora. Documento da empresa vai para endereços que terminam em ${ours}.`,
            ),
          ],
          hint: {
            ask: 'Ela só pediu uma planilha. Qual é o problema?',
            reply: [
              'Pense no que tem dentro da planilha e para onde ela iria. Depois veja de qual número veio o pedido.',
            ],
          },
        },
        {
          id: 'fornecedor-sigiloso',
          kind: 'chat',
          prompt: 'Mais um pedido da "Marina". Qual resposta você manda?',
          card: {
            channel: 'whatsapp',
            contactName: 'Marina Duarte',
            contactDetail: '+55 11 90000-9054',
            notice: notSaved,
            messages: [
              {
                from: 'them',
                text: [
                  'Preciso que você faça uma transferência de R$ 4.500 para um fornecedor ',
                  s('ainda hoje', 1),
                  '.',
                ],
                time: '16:20',
              },
              { from: 'me', text: 'Posso te ligar para entender melhor?', time: '16:22' },
              {
                from: 'them',
                text: [
                  s('Não dá, estou em reunião até tarde', 2),
                  '. ',
                  s('É sigiloso, não comente com ninguém', 3),
                  '. Já te mando os dados da conta.',
                ],
                time: '16:22',
              },
            ],
          },
          options: [
            'Só faço pagamento pelo financeiro. Te chamo no chat da empresa.',
            'Tudo bem, pode mandar os dados da conta que eu resolvo ainda hoje.',
            'Faço, mas antes me manda um áudio para eu ter certeza de que é você.',
          ],
          answer: 0,
          clues: [
            danger(1, 'Pagamento com prazo curto: pressa é pista.'),
            danger(
              2,
              'Você ofereceu uma ligação e a pessoa fugiu. Quem é de verdade aceita confirmar por outro canal.',
            ),
            danger(3, '"Não comente com ninguém" serve para você não confirmar com outra pessoa.'),
            danger(
              4,
              'Áudio também engana: hoje dá para imitar a voz de alguém com poucos segundos de gravação.',
            ),
          ],
          hint: {
            ask: 'Como eu ajudo sem correr risco?',
            reply: [
              'Pagamento tem um caminho certo na empresa. Pense em qual é e em como falar com a Marina por um canal que você já usa.',
            ],
          },
        },
        {
          id: 'pauta-da-helena',
          kind: 'chat',
          prompt: 'A Helena, do seu time, mandou mensagem do número de sempre. Qual resposta faz sentido?',
          card: {
            channel: 'whatsapp',
            contactName: 'Helena Prado',
            contactDetail: s('+55 11 90000-3172', 1),
            messages: [
              {
                from: 'them',
                text: 'Oi! Você consegue me mandar a pauta da reunião de amanhã?',
                time: '11:05',
              },
              {
                from: 'them',
                text: [s('Pode ser pelo chat da empresa mesmo, sem pressa', 2), '. Obrigada!'],
                time: '11:05',
              },
            ],
          },
          options: [
            'Antes, me manda uma foto do seu crachá, por favor.',
            'Mando, sim! Já te passo pelo chat da empresa.',
            'Só mando se você me ligar antes para confirmar.',
          ],
          answer: 1,
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, 'Contato salvo, com o número de sempre da Helena.'),
            safe(2, 'Pede um documento de trabalho, pelo canal da empresa, sem pressa.'),
            safe(
              3,
              'Não pede dinheiro, código, senha nem programa. Desconfiar de tudo também atrapalha o trabalho.',
            ),
          ],
          hint: {
            ask: 'Toda mensagem no WhatsApp é suspeita?',
            reply: [
              'Não. Veja quem mandou, se tem pressa e se pede dinheiro, código, senha ou programa. Se nada disso aparece, é conversa normal de trabalho.',
            ],
          },
        },
        {
          id: 'primeiro-passo',
          kind: 'choice',
          prompt:
            'Um número novo diz ser a Marina e pede um favor com pressa. Qual é o melhor primeiro passo?',
          options: [
            'Fazer logo o favor, para não atrasar a liderança',
            'Perguntar no próprio chat se é ela de verdade',
            'Confirmar pelo número antigo ou pelo chat da empresa',
          ],
          answer: 2,
          clues: [
            danger(
              1,
              'Perguntar no próprio chat é falar com quem mandou o golpe. Ele vai dizer que é ela, sim.',
            ),
            safe(2, 'Um canal que você já conhecia antes da mensagem é o que prova quem está falando.'),
          ],
          hint: {
            ask: 'Como eu tenho certeza de quem está falando?',
            reply: [
              'Use um caminho que você já tinha antes dessa mensagem chegar. O número novo não prova nada.',
            ],
          },
        },
      ],
    },
    {
      key: 'whatsapp-support',
      questions: [
        {
          id: 'central-banco-ipe',
          kind: 'judge',
          prompt: 'Você atende esta ligação. Golpe ou seguro?',
          card: {
            channel: 'call',
            callerName: s('Central de Segurança Banco Ipê', 3),
            callerNumber: '+55 11 90000-3390',
            lines: [
              'Boa tarde, aqui é da central de segurança do Banco Ipê.',
              [s('Identificamos uma compra de R$ 1.890 no seu cartão', 1), '. Foi você?'],
              [
                'Para cancelar, vou mandar um código por SMS. ',
                s('Me diga o código e a senha do cartão', 2),
                ' que eu bloqueio agora.',
              ],
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Começa com um susto, para você agir sem pensar.'),
            danger(2, 'Banco nenhum pede senha ou código por telefone. Nunca.'),
            danger(
              3,
              'O nome na tela qualquer um coloca. Desligue e ligue para o número que está atrás do seu cartão.',
            ),
          ],
          hint: {
            ask: 'O nome do banco apareceu na tela. Não é prova?',
            reply: [
              'Não. O nome e até o número na tela podem ser falsos. Repare no que a pessoa está pedindo.',
            ],
          },
        },
        {
          id: 'ti-programa-remoto',
          kind: 'judge',
          prompt: 'Agora, uma ligação do "time de tecnologia". Golpe ou seguro?',
          card: {
            channel: 'call',
            callerName: 'Time de Tecnologia',
            callerNumber: '+55 11 90000-5547',
            lines: [
              [s(`Oi, aqui é o Otávio Reis, do time de tecnologia da ${org.name}`, 4), '.'],
              [s('Seu computador está mandando um alerta de vírus', 1), ' para a gente.'],
              [
                'Para resolver daqui, ',
                s('instale o AjudaRemota, um programa de acesso remoto', 2),
                '. Vou te mandar o link por WhatsApp: ',
                s(`${support}/ajuda`, 3),
                '.',
              ],
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Susto de vírus, para você agir rápido.'),
            danger(
              2,
              'Programa de acesso remoto dá o controle do seu computador para quem ligou. O time de tecnologia não pede isso numa ligação surpresa.',
            ),
            danger(3, `O link é ${support}, que não é o nosso ${org.domain}.`),
            danger(4, 'Ele usou o nome de alguém do time de tecnologia. Nome é fácil de descobrir.'),
          ],
          hint: {
            ask: 'Ele sabia o nome de alguém do time de tecnologia. Isso não prova?',
            reply: [
              'Nomes de quem trabalha na empresa são fáceis de achar na internet. Repare no que ele quer que você faça no seu computador.',
            ],
          },
        },
        {
          id: 'desligar-e-ligar',
          kind: 'choice',
          prompt:
            'Alguém ligou dizendo ser do banco e avisou de uma compra estranha no seu cartão. Como saber se era o banco mesmo?',
          options: [
            'Pedir o nome completo e o cargo de quem ligou',
            'Ver se a pessoa sabe o meu CPF e o meu endereço',
            'Ligar de volta para o número que apareceu na tela',
            'Desligar e ligar para o número atrás do cartão',
          ],
          answer: 3,
          clues: [
            danger(1, 'Nome qualquer um inventa. E o golpista às vezes já sabe o seu CPF.'),
            danger(2, 'O número na tela pode ser falso. Ligar de volta pode cair no golpista de novo.'),
            safe(3, 'O número atrás do cartão ou no app do banco é um caminho que você já conhece.'),
          ],
          hint: {
            ask: 'Qual número é confiável?',
            reply: ['O que você já tinha antes da ligação, e não um que a própria ligação te deu.'],
          },
        },
        {
          id: 'chamado-da-impressora',
          kind: 'judge',
          prompt:
            'De manhã, você abriu um chamado para o time de tecnologia porque a impressora não funcionava. À tarde, toca o telefone. Golpe ou seguro?',
          card: {
            channel: 'call',
            callerName: 'Otávio Reis (Tecnologia)',
            callerNumber: '+55 11 90000-2041',
            lines: [
              `Oi, aqui é o Otávio, do time de tecnologia da ${org.name}.`,
              [s('Vi o chamado que você abriu hoje sobre a impressora', 1), '.'],
              [s('Posso passar na sua mesa às 15h para ver de perto?', 2)],
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, 'Você abriu o chamado. A ligação era esperada.'),
            safe(2, 'Ele vem ver de perto, num horário combinado com você.'),
            safe(3, 'Não pede senha, código nem para instalar programa.'),
          ],
          hint: {
            ask: 'Toda ligação do time de tecnologia é suspeita?',
            reply: [
              'Não. Pense se você pediu ajuda antes e veja o que a pessoa pede. Senha, código e programa são os sinais de alerta.',
            ],
          },
        },
        {
          id: 'linha-suspensa',
          kind: 'choice',
          prompt: 'Chegou este SMS. Qual é o maior sinal de golpe?',
          card: {
            channel: 'sms',
            contactName: 'Telvora Telecom',
            contactDetail: '+55 11 90000-6020',
            messages: [
              {
                from: 'them',
                text: [
                  'Telvora Telecom: sua linha será suspensa ',
                  s('hoje às 18h', 1),
                  ' por uma pendência. ',
                  s('Pague R$ 39,90 em telvora-pendencia.net', 2),
                  ' para manter.',
                ],
                time: '08:31',
              },
            ],
          },
          options: [
            'Ameaça cortar a linha hoje e pede pagamento por link',
            'A mensagem vem assinada com o nome da operadora',
            'O valor é pequeno, baixo demais para ser golpe',
          ],
          answer: 0,
          clues: [
            danger(1, 'Prazo de horas com ameaça de corte: pressa é pista.'),
            danger(2, 'Pagamento por link de mensagem. Confira a conta no app ou no site que você já usa.'),
            danger(3, 'Valor baixo não prova nada. O golpe quer os dados do seu cartão, não só os R$ 39,90.'),
          ],
          hint: {
            ask: 'Como eu sei se tenho mesmo uma conta atrasada?',
            reply: [
              'Entre no app ou no site da operadora pelo caminho de sempre, sem usar o link. Se tiver pendência, ela aparece lá.',
            ],
          },
        },
      ],
    },
    {
      key: 'whatsapp-code',
      questions: [
        {
          id: 'codigo-sem-pedir',
          kind: 'choice',
          prompt: 'Chegou este SMS, mas você não pediu código nenhum. O que isso pode querer dizer?',
          card: {
            channel: 'sms',
            contactName: 'NuvemBox',
            messages: [
              {
                from: 'them',
                text: [
                  'NuvemBox: ',
                  s('Seu código é 482 913', 1),
                  '. ',
                  s('Não compartilhe com ninguém', 2),
                  '.',
                ],
                time: '10:02',
              },
            ],
          },
          options: [
            'A NuvemBox está testando se o meu número funciona',
            'Alguém pode estar tentando entrar na minha conta',
            'É só um aviso, então posso passar para quem pedir',
          ],
          answer: 1,
          clues: [
            danger(1, 'Código que você não pediu é sinal de que alguém está tentando entrar numa conta sua.'),
            safe(2, 'A própria mensagem avisa: não compartilhe com ninguém.'),
            danger(3, 'Não passe o código para ninguém. Se for uma conta da empresa, avise a segurança.'),
          ],
          hint: {
            ask: 'Por que chega código sem eu pedir?',
            reply: [
              'O código é a última porta de uma conta. Pense em quem pediu esse código, se não foi você.',
            ],
          },
        },
        {
          id: 'codigo-por-engano',
          kind: 'chat',
          prompt: 'Um minuto depois do SMS com o código, chega esta mensagem. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: '+55 11 90000-6612',
            notice: notSaved,
            messages: [
              {
                from: 'them',
                text: [
                  'Oi! Desculpa, ',
                  s('coloquei seu número sem querer', 1),
                  ' e te mandei um código por engano.',
                ],
                time: '10:03',
              },
              {
                from: 'them',
                text: [
                  s('Pode me passar o código que chegou aí?', 2),
                  ' ',
                  s('É rapidinho, preciso dele agora', 3),
                  '.',
                ],
                time: '10:03',
              },
            ],
          },
          options: [
            'Não vou passar. Código que chega no meu celular é só meu.',
            'Passo, sim. Foi engano, sem problema, acontece com todo mundo.',
            'Mando só os três primeiros números para te ajudar a resolver.',
          ],
          answer: 0,
          clues: [
            danger(1, 'O código chegou porque alguém pediu, usando o seu número. Não foi engano.'),
            danger(2, 'Quem tem o código entra na sua conta. Pode ser até o seu WhatsApp.'),
            danger(3, 'Pressa, de novo, para você não pensar.'),
            danger(4, 'Parte do código também ajuda o golpista. Não passe nenhum número.'),
          ],
          hint: {
            ask: 'E se foi engano mesmo?',
            reply: ['Pense em por que o código chegou no seu celular e não no da pessoa.'],
          },
        },
        {
          id: 'falsa-ti-por-sms',
          kind: 'chat',
          prompt: 'Um SMS de um número desconhecido diz ser do time de tecnologia. Qual resposta você manda?',
          card: {
            channel: 'sms',
            contactName: '+55 11 90000-1187',
            notice: notSaved,
            messages: [
              {
                from: 'them',
                text: [
                  s(`Aqui é o Otávio, do time de tecnologia da ${org.name}`, 1),
                  '. Estamos trocando o sistema de e-mail.',
                ],
                time: '15:40',
              },
              {
                from: 'them',
                text: [
                  'Vai chegar um código no seu celular. ',
                  s('Me passe assim que chegar', 2),
                  ' para eu confirmar seu acesso.',
                ],
                time: '15:41',
              },
            ],
          },
          options: [
            'Tá bom, te passo o código assim que ele chegar.',
            'Me liga, que eu prefiro falar o código por telefone.',
            'Código eu não passo. Vou chamar o time de tecnologia.',
          ],
          answer: 2,
          clues: [
            danger(1, 'Nome de alguém do time de tecnologia, mas de um número que você não conhece.'),
            danger(2, 'O time de tecnologia nunca precisa do código que chega no seu celular. Ele é só seu.'),
            danger(3, 'Falar o código por telefone é o mesmo que passar por mensagem.'),
            safe(
              4,
              'Na dúvida, fale com o time de tecnologia pelo caminho de sempre, como o canal de chamados que você já usa.',
            ),
          ],
          hint: {
            ask: 'Se for mesmo o time de tecnologia, eu não vou atrapalhar?',
            reply: [
              'O time de tecnologia de verdade consegue trabalhar sem o seu código. Pense num jeito de falar com ele que você já conhecia antes.',
            ],
          },
        },
        {
          id: 'insiste-e-culpa',
          kind: 'chat',
          prompt: 'Você recusou, e a pessoa insistiu. E agora?',
          card: {
            channel: 'whatsapp',
            contactName: '+55 11 90000-6612',
            notice: notSaved,
            messages: [
              { from: 'them', text: 'Pode me passar o código que chegou aí? Foi engano meu.', time: '10:05' },
              { from: 'me', text: 'Desculpa, código eu não passo.', time: '10:06' },
              {
                from: 'them',
                text: [
                  s('Por favor, é urgente!', 1),
                  ' ',
                  s('Se você não passar, minha conta vai ser bloqueada e a culpa vai ser sua', 2),
                  '.',
                ],
                time: '10:06',
              },
            ],
          },
          options: [
            'Tá bom, para não te prejudicar: 482 913.',
            'Não vou passar. Vou bloquear este número.',
            'Me explica melhor para que você precisa dele.',
          ],
          answer: 1,
          clues: [
            danger(1, 'Você disse não e a pressa aumentou. O golpe aperta quando você resiste.'),
            danger(2, 'Jogar a culpa em você é um truque. A conta dessa pessoa não depende de você.'),
            safe(
              3,
              'Recusar e bloquear está certo. Continuar a conversa só dá mais tempo para o golpista te convencer.',
            ),
          ],
          hint: {
            ask: 'Fico com dó. E se for verdade?',
            reply: [
              'Repare como a mensagem mudou depois que você disse não. Quem precisa de ajuda de verdade não joga a culpa em você.',
            ],
          },
        },
        {
          id: 'codigo-que-voce-pediu',
          kind: 'judge',
          prompt:
            'Você está entrando no app do Banco Ipê e pediu um código. Chega este SMS. Golpe ou seguro?',
          card: {
            channel: 'sms',
            contactName: 'Banco Ipê',
            messages: [
              {
                from: 'them',
                text: [
                  'Banco Ipê: ',
                  s('Seu código é 482 913', 1),
                  '. ',
                  s('Não compartilhe com ninguém', 2),
                  '.',
                ],
                time: '19:22',
              },
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, 'Você mesmo pediu o código agora, no app que já estava usando.'),
            safe(2, 'A mensagem não pede nada, só avisa para não compartilhar.'),
            safe(3, 'Digite o código só no app do banco. Ninguém mais precisa dele.'),
          ],
          hint: {
            ask: 'Todo SMS com código é golpe?',
            reply: ['Não. Pense em quem pediu esse código e no que a mensagem pede para você fazer.'],
          },
        },
      ],
    },
    {
      key: 'whatsapp-challenge',
      questions: [
        {
          id: 'caixa-do-celular',
          kind: 'challenge',
          prompt: 'Marque todos os golpes. Tem SMS, WhatsApp e e-mail misturados.',
          items: [
            {
              id: 'banco-sms',
              channel: 'sms',
              from: 'Banco Ipê',
              detail: '+55 11 90000-3390',
              preview:
                'Compra de R$ 1.890 aprovada. Não foi você? Ligue agora para 11 90000-3390 e informe a senha do cartão para cancelar.',
              scam: true,
              clue: 1,
            },
            {
              id: 'caio-sala',
              channel: 'whatsapp',
              from: 'Caio Mendes',
              detail: 'Nos seus contatos',
              preview: 'A reunião das 14h passou para a sala 3. Te vejo lá!',
              scam: false,
              clue: 2,
            },
            {
              id: 'marina-cartoes',
              channel: 'whatsapp',
              from: 'Marina Duarte',
              detail: '+55 11 90000-4821, fora dos seus contatos',
              preview: 'Oi, é a Marina, número novo. Compre 5 cartões-presente e me mande os códigos.',
              scam: true,
              clue: 3,
            },
            {
              id: 'lucia-notas',
              channel: 'email',
              from: 'Lúcia Fontes',
              detail: org.address('lucia.fontes'),
              subject: 'Fechamento do mês',
              preview: 'Lembrete: lancem as notas fiscais no sistema até sexta, como sempre.',
              scam: false,
              clue: 4,
            },
            {
              id: 'codigo-engano',
              channel: 'sms',
              from: '+55 11 90000-6612',
              detail: 'Número desconhecido',
              preview: 'Te mandei um código por engano. Pode me passar? É urgente.',
              scam: true,
              clue: 5,
            },
          ],
          clues: [
            danger(
              1,
              'Banco Ipê: susto com uma compra, um número para ligar e pedido de senha. Banco não pede senha. Ligue só para o número atrás do cartão.',
            ),
            safe(2, 'Caio: contato salvo, assunto de trabalho, não pede nada.'),
            danger(3, 'Marina: número novo, pressa e pedido de cartões-presente.'),
            safe(4, `Lúcia: endereço ${ours}, lembrete de rotina, sem link e sem pressa.`),
            danger(5, 'Código por engano: ninguém precisa do código que chega no seu celular.'),
          ],
          hint: {
            ask: 'Por onde eu começo?',
            reply: [
              'Em cada mensagem, veja quem mandou e o que ela pede. Dinheiro, código, senha ou ligar para um número da própria mensagem são sinais de alerta. Pode haver mais de um golpe.',
            ],
          },
        },
        {
          id: 'colega-numero-provisorio',
          kind: 'spot',
          prompt: 'Esta conversa tem 3 pistas. Toque nas três.',
          card: {
            channel: 'whatsapp',
            contactName: z('name', 'Caio Mendes'),
            contactDetail: '+55 11 90000-7702',
            notice: z('notice', notSaved, 1),
            messages: [
              {
                from: 'them',
                text: [
                  z('hello', 'Oi, tudo bem?'),
                  ' ',
                  z('story', 'Meu celular quebrou e estou usando este número por uns dias.', 2),
                ],
                time: '13:10',
              },
              {
                from: 'them',
                text: [
                  z('ask', 'Vai chegar um código de 6 números no seu celular. Me passa?', 3),
                  ' É para eu voltar para o grupo do time.',
                ],
                time: '13:11',
              },
            ],
          },
          answer: ['notice', 'story', 'ask'],
          clues: [
            danger(
              1,
              'O nome é do Caio, mas o número não está nos seus contatos. Qualquer pessoa coloca um nome no perfil.',
            ),
            danger(
              2,
              'A história do celular quebrado serve para explicar o número novo. Confirme com o Caio por outro canal.',
            ),
            danger(
              3,
              'Pede o código que vai chegar no seu celular. Com ele, a pessoa entra no seu WhatsApp.',
            ),
          ],
          hint: {
            ask: 'Quais são as três?',
            reply: [
              'Uma está em quem mandou, outra na história que a pessoa conta e a última no que ela pede para você fazer.',
            ],
          },
        },
        {
          id: 'numero-certo-pedido-errado',
          kind: 'judge',
          prompt:
            'Desta vez, a ligação aparece com o nome e o número do Otávio, do time de tecnologia. Golpe ou seguro?',
          card: {
            channel: 'call',
            callerName: s('Otávio Reis (Tecnologia)', 1),
            callerNumber: '+55 11 90000-2041',
            lines: [
              `Oi, aqui é o Otávio, do time de tecnologia da ${org.name}.`,
              [s('Hoje vamos trocar os computadores do seu andar', 2), '.'],
              [
                s('Me fala sua senha', 3),
                ' para eu passar seus arquivos para a máquina nova antes de você chegar.',
              ],
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Nome e número na tela podem ser imitados. O que decide é o que a pessoa pede.'),
            danger(2, 'Uma história comum, para o pedido parecer normal.'),
            danger(
              3,
              'O time de tecnologia nunca pede sua senha. Nem por telefone, nem quando parece ser alguém que você conhece.',
            ),
          ],
          hint: {
            ask: 'O número é o do Otávio. Não é seguro?',
            reply: [
              'O número ajuda, mas não decide. Repare no que ele pede e pense se o time de tecnologia precisaria disso.',
            ],
          },
        },
        {
          id: 'lucia-transferencia',
          kind: 'chat',
          prompt: 'A Lúcia, do financeiro, mandou mensagem do número de sempre. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Lúcia Fontes',
            contactDetail: s('+55 11 90000-1458', 1),
            messages: [
              {
                from: 'them',
                text: [
                  'Oi! Estou sem acesso ao computador. ',
                  s('Você consegue fazer uma transferência de R$ 3.800 para um fornecedor?', 2),
                ],
                time: '17:02',
              },
              {
                from: 'them',
                text: [s('É urgente, te explico depois', 3), '. Já te mando os dados da conta.'],
                time: '17:02',
              },
            ],
          },
          options: [
            'Faço agora. Se é o seu número de sempre, eu confio.',
            'Me manda os dados que eu vejo o que dá para fazer.',
            'Antes, vou te ligar no telefone normal para confirmar.',
          ],
          answer: 2,
          clues: [
            danger(
              1,
              'O número é o de sempre, mas contas de WhatsApp são invadidas. Ligue pelo telefone normal, não pelo WhatsApp: se a conta foi invadida, quem atende no WhatsApp é o golpista.',
            ),
            danger(2, 'Pedido de dinheiro por mensagem, fora do caminho normal do financeiro.'),
            danger(3, '"É urgente, te explico depois": pressa e nenhuma explicação.'),
          ],
          hint: {
            ask: 'É a Lúcia, do contato salvo. Por que desconfiar?',
            reply: [
              'Contas de WhatsApp podem ser invadidas. Quando o pedido é dinheiro com pressa, pense em como ouvir a própria Lúcia antes.',
            ],
          },
        },
        {
          id: 'ja-passei-o-codigo',
          kind: 'choice',
          prompt: 'Você passou um código para alguém e depois percebeu que era golpe. O que fazer agora?',
          options: [
            'Avisar a segurança e trocar a senha da conta na hora',
            'Apagar a conversa e torcer para não dar nada',
            'Esperar para ver se acontece alguma coisa',
          ],
          answer: 0,
          clues: [
            safe(1, 'Avisar rápido é o que mais ajuda. Dá tempo de proteger a conta antes do estrago.'),
            danger(2, 'Apagar a conversa faz sumir as pistas que ajudam a segurança.'),
            danger(3, 'Esperar dá tempo para o golpista usar a sua conta.'),
          ],
          hint: {
            ask: 'Vou levar bronca se eu contar?',
            reply: ['Ninguém leva bronca por avisar. Pense no que dá mais tempo para proteger a sua conta.'],
          },
        },
      ],
    },
    {
      key: 'whatsapp-trophy',
      questions: [
        {
          id: 'apresentacao-impressa',
          kind: 'judge',
          prompt: 'Mensagem da Marina, do número de sempre. Golpe ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Marina Duarte',
            contactDetail: s('+55 11 90000-1010', 1),
            messages: [
              {
                from: 'them',
                text: [
                  'Oi! ',
                  s('Pode levar a apresentação impressa para a reunião das 15h?', 2),
                  ' Obrigada!',
                ],
                time: '13:30',
              },
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, 'Contato salvo, com o número de sempre da Marina.'),
            safe(2, 'Um pedido normal de trabalho, com tempo para fazer.'),
            safe(3, 'Não pede dinheiro, código, senha, programa nem segredo.'),
          ],
          hint: {
            ask: 'É a minha liderança. Devo desconfiar?',
            reply: [
              'Use o roteiro: quem mandou, se tem pressa e se pede dinheiro, código, senha ou programa. Veja o que aparece aqui.',
            ],
          },
        },
        {
          id: 'taxa-de-entrega',
          kind: 'spot',
          prompt: 'Toque nas 2 pistas deste SMS.',
          card: {
            channel: 'sms',
            contactName: z('sender', 'LevaTudo Entregas'),
            contactDetail: '+55 11 90000-8830',
            messages: [
              {
                from: 'them',
                text: [
                  z('status', 'Sua encomenda não pôde ser entregue.'),
                  ' ',
                  z('fee', 'Pague a taxa de R$ 4,90 até hoje', 1),
                  ' em ',
                  z('link', 'levatudo-reentrega.net', 2),
                  ' para receber.',
                ],
                time: '12:47',
              },
            ],
          },
          answer: ['fee', 'link'],
          clues: [
            danger(1, 'Taxa pequena com prazo de hoje. O valor baixo é para você pagar sem pensar.'),
            danger(2, 'Link de fora para pagar. Confira a entrega no site ou no app que você já usa.'),
            danger(3, 'Se você nem esperava uma encomenda, é mais um sinal.'),
          ],
          hint: {
            ask: 'Onde estão as pistas?',
            reply: [
              'Uma está no que a mensagem pede para você pagar. A outra está em onde ela quer que você pague.',
            ],
          },
        },
        {
          id: 'programa-pelo-whatsapp',
          kind: 'chat',
          prompt: 'O "time de tecnologia" agora chama no WhatsApp. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Time de Tecnologia',
            contactDetail: '+55 11 90000-5547',
            notice: s(notSaved, 1),
            messages: [
              {
                from: 'them',
                text: [`Oi, aqui é do time de tecnologia da ${org.name}. Seu computador está desatualizado.`],
                time: '09:50',
              },
              {
                from: 'them',
                text: [
                  s('Instale este programa de acesso remoto para eu atualizar daqui', 2),
                  ': ',
                  s(`${support}/ajudaremota`, 3),
                ],
                time: '09:51',
              },
            ],
          },
          options: [
            'Valeu pelo aviso! Vou instalar agora, antes da reunião.',
            'Não vou instalar. Vou falar com o time de tecnologia.',
            'Instalo depois do almoço, pode ser? Estou sem tempo agora.',
          ],
          answer: 1,
          clues: [
            danger(1, 'Diz ser do time de tecnologia, mas escreve de um número fora dos seus contatos.'),
            danger(2, 'Programa de acesso remoto entrega o controle do seu computador para quem pediu.'),
            danger(3, `O link é de ${support}, não de ${org.domain}.`),
            safe(4, 'O caminho de sempre do time de tecnologia é o canal de chamados que você já usa.'),
          ],
          hint: {
            ask: 'Mas meu computador pode estar desatualizado mesmo.',
            reply: [
              'Pode. Mesmo assim, pense em qual é o caminho de sempre para falar com o time de tecnologia.',
            ],
          },
        },
        {
          id: 'resumo-da-unidade',
          kind: 'choice',
          prompt: 'Qual destas frases resume esta unidade?',
          options: [
            'Se o nome, a foto e o jeito de escrever batem, pode confiar no pedido',
            'Ligação é sempre mais segura: na dúvida, peça para a pessoa te ligar',
            'Pediu dinheiro, código, senha ou programa? Confirme por um canal conhecido',
          ],
          answer: 2,
          clues: [
            danger(1, 'Nome, foto e até o número na tela podem ser imitados.'),
            danger(2, 'Ligação também engana. Até a voz pode ser imitada.'),
            safe(
              3,
              'Esse é o roteiro: viu pedido de dinheiro, código, senha ou programa, confirme por um caminho que você já usava antes.',
            ),
          ],
          hint: {
            ask: 'Qual era o roteiro mesmo?',
            reply: ['Pense no que os golpes desta unidade pediam e no que você fez para conferir.'],
          },
        },
      ],
    },
  ]
}
