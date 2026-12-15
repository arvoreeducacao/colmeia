import { danger, s, safe, z } from '../build.js'
import type { Org } from '../org.js'
import type { LessonContent } from '../types.js'

export function emailLessons(org: Org): LessonContent[] {
  const ours = `@${org.domain}`
  const billing = org.lookalike.hyphen('pagamentos')
  const typo = org.lookalike.typo()
  const otherTld = org.lookalike.otherTld()

  return [
    {
      key: 'email-sender',
      questions: [
        {
          id: 'boleto-falso',
          kind: 'judge',
          prompt: 'Chegou esse e-mail no seu trabalho. Dá para confiar?',
          card: {
            channel: 'email',
            fromName: `Financeiro ${org.name}`,
            fromAddress: s(`financeiro@${billing}`, 1),
            avatarColor: '#5b6bd6',
            time: '09:12',
            subject: 'Boleto vencido: regularize hoje',
            body: [
              [
                'Olá, identificamos um boleto em aberto no seu nome. Para evitar o bloqueio do seu acesso, regularize ',
                s('até as 18h de hoje', 2),
                '.',
              ],
            ],
            attachment: s('boleto_0923.html', 3),
            button: { label: 'Ver boleto', url: `https://${billing}/boleto` },
          },
          answer: 'risky',
          rightTitle: 'Isso! Era golpe.',
          clues: [
            danger(1, `O endereço é ${billing}. O nosso termina em ${ours}.`),
            danger(2, 'Prazo de poucas horas, para você agir sem pensar.'),
            danger(
              3,
              'Boleto de verdade não vem em arquivo .html. Esse tipo de arquivo abre uma página que pode pedir seus dados.',
            ),
          ],
          hint: {
            ask: 'Como eu sei se esse boleto é de verdade?',
            reply: [
              `Olhe o endereço depois do @, não o nome em cima. Qualquer pessoa pode se chamar Financeiro ${org.name}.`,
              [`O financeiro da ${org.name} sempre escreve de `, s(ours), '. Compare com o desse e-mail.'],
            ],
          },
        },
        {
          id: 'pauta-reuniao',
          kind: 'judge',
          prompt: 'E esse aqui, de uma colega de time?',
          card: {
            channel: 'email',
            fromName: 'Helena Prado',
            fromAddress: s(org.address('helena.prado'), 1),
            time: '10:40',
            subject: 'Pauta da reunião de quinta',
            body: [
              [
                'Oi! Deixei a pauta da reunião de quinta na pasta do time. Se quiser incluir algum assunto, me responde aqui ',
                s('até quarta', 2),
                '.',
              ],
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, `O endereço termina em ${ours}, o nosso.`),
            safe(2, 'O prazo é tranquilo e o assunto faz parte do seu trabalho.'),
            safe(3, 'Não pede senha, pagamento nem clique em link.'),
          ],
          hint: {
            ask: 'Tem algo estranho nesse e-mail?',
            reply: [
              'Confira três coisas: o endereço depois do @, se tem pressa exagerada e se pede senha, pagamento ou clique.',
              'Se as três estiverem tranquilas, é um e-mail normal de trabalho.',
            ],
          },
        },
        {
          id: 'quem-mandou',
          kind: 'choice',
          prompt: 'Qual parte deste e-mail mostra quem mandou de verdade?',
          card: {
            channel: 'email',
            fromName: 'Suporte da Conta',
            fromAddress: s(`suporte@${typo}`, 2),
            time: '08:03',
            subject: 'Atualize seu cadastro',
            body: ['Seu cadastro está incompleto. Atualize hoje para não perder o acesso.'],
            button: { label: 'Atualizar cadastro', url: `https://${typo}/cadastro` },
          },
          options: [
            'O nome Suporte da Conta',
            'O endereço depois do @',
            'O assunto do e-mail',
            'O botão azul',
          ],
          answer: 1,
          clues: [
            danger(1, 'O nome em cima qualquer pessoa escreve. O endereço depois do @ é o que conta.'),
            danger(2, `Aqui ele é ${typo}. Parece o nosso, mas tem uma letra trocada.`),
          ],
          hint: {
            ask: 'Onde eu olho para saber quem mandou?',
            reply: [
              'Logo abaixo do nome tem o endereço completo. No celular, às vezes é preciso tocar no nome para ver. Leia o que vem depois do @, letra por letra.',
            ],
          },
        },
        {
          id: 'comunicado-outro-final',
          kind: 'judge',
          prompt: 'Um comunicado interno. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Comunicados ${org.name}`,
            fromAddress: s(`comunicados@${otherTld}`, 1),
            time: '14:21',
            subject: 'Nova regra de acesso: confirme a leitura',
            body: [
              [
                'Publicamos uma nova regra de acesso aos sistemas. Leia e ',
                s('confirme com seu e-mail e senha', 2),
                ' até o fim do dia.',
              ],
            ],
            button: { label: 'Confirmar leitura', url: `https://${otherTld}/confirmar` },
          },
          answer: 'risky',
          clues: [
            danger(
              1,
              `O endereço termina em ${otherTld}. O nosso é ${org.domain}. Um final diferente muda tudo.`,
            ),
            danger(2, 'Comunicado de verdade não pede senha para confirmar leitura.'),
          ],
          hint: {
            ask: 'O nome é da empresa. Então é seguro?',
            reply: [
              [
                'O nome não prova nada. Compare o final do endereço com ',
                s(org.domain),
                ', letra por letra, até o último ponto.',
              ],
            ],
          },
        },
        {
          id: 'nome-do-chefe',
          kind: 'choice',
          prompt: 'Chegou um e-mail com o nome da sua liderança, mas o endereço é de fora. O que você faz?',
          options: [
            'Respondo, porque o nome está certo',
            'Confiro com ela por outro canal',
            'Encaminho para o time todo ver',
          ],
          answer: 1,
          clues: [
            danger(
              1,
              'O nome no e-mail não prova nada. Confirme por um canal que você já usa: chat da empresa, telefone conhecido ou ao vivo.',
            ),
            danger(
              2,
              org.reportEmail
                ? `Se for golpe, encaminhe só para ${org.reportEmail}, o e-mail da segurança. Mandar para o time todo espalha o problema.`
                : 'Se for golpe, reporte para a segurança. Encaminhar espalha o problema.',
            ),
          ],
          hint: {
            ask: 'E se for ela mesmo, de um e-mail pessoal?',
            reply: [
              'Pode até ser. Por isso você confirma por um caminho que já conhece. Se for ela, leva um minuto. Se não for, você evitou um golpe.',
            ],
          },
        },
      ],
    },
    {
      key: 'email-urgency',
      questions: [
        {
          id: 'caixa-desativada',
          kind: 'choice',
          prompt: 'O que esse e-mail quer que você sinta?',
          card: {
            channel: 'email',
            fromName: 'Administrador de E-mail',
            fromAddress: s(`admin@${org.lookalike.hyphen('webmail')}`, 3),
            time: '07:55',
            subject: s('Sua caixa de e-mail será desativada', 2),
            body: [
              [
                'Sua caixa atingiu o limite. Ela será desativada ',
                s('em 2 horas', 1),
                '. Clique abaixo para manter seu e-mail.',
              ],
            ],
            button: { label: 'Manter meu e-mail', url: `https://${org.lookalike.hyphen('webmail')}/manter` },
          },
          options: [
            'Calma, porque é só um aviso de rotina',
            'Pressa e medo de perder o e-mail',
            'Curiosidade sobre o limite da caixa',
          ],
          answer: 1,
          clues: [
            danger(1, '"Em 2 horas" é para você agir antes de pensar.'),
            danger(2, '"Será desativada" assusta. O medo é a ferramenta do golpe.'),
            danger(3, 'E o endereço nem é da empresa.'),
          ],
          hint: {
            ask: 'Por que eles colocam prazo tão curto?',
            reply: [
              'Com pressa, ninguém confere o remetente nem o link. O prazo curto é feito para pular essa parte.',
            ],
          },
        },
        {
          id: 'favor-sigiloso',
          kind: 'judge',
          prompt: 'Um pedido da liderança. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Liderança ${org.name}`,
            fromAddress: s(`lideranca@${typo}`, 3),
            time: '11:02',
            subject: 'Preciso de um favor agora',
            body: [
              'Estou em reunião e não consigo falar. Preciso que você pague um fornecedor.',
              [
                'Tem que ser ',
                s('hoje até as 15h', 1),
                '. ',
                s('É sigiloso, não comente com ninguém', 2),
                '. Te mando os dados em seguida.',
              ],
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Prazo curto para um pagamento: pressa é pista.'),
            danger(2, '"Não comente com ninguém" serve para você não confirmar com outra pessoa.'),
            danger(3, `O endereço é ${typo}, com uma letra trocada.`),
          ],
          hint: {
            ask: 'E se for mesmo a liderança?',
            reply: [
              'Pagamento nunca sai de um pedido por e-mail com pressa e segredo. Confirme por telefone conhecido ou ao vivo. Liderança de verdade entende.',
            ],
          },
        },
        {
          id: 'manutencao-sabado',
          kind: 'judge',
          prompt: 'Um aviso do time de tecnologia. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Tecnologia ${org.name}`,
            fromAddress: s(org.address('tecnologia'), 1),
            time: '16:30',
            subject: 'Manutenção programada no sábado',
            body: [
              [
                'No sábado, das 8h às 10h, o sistema de chamados fica fora do ar para manutenção. ',
                s('Você não precisa fazer nada', 2),
                '.',
              ],
            ],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, `O endereço termina em ${ours}.`),
            safe(2, 'Avisa com antecedência e não pede nada: nem senha, nem clique, nem pagamento.'),
          ],
          hint: {
            ask: 'Todo aviso do time de tecnologia é suspeito?',
            reply: [
              'Não. Aviso que só informa, sem pedir senha, clique ou pressa, é normal. Desconfie quando o aviso pede alguma ação rápida.',
            ],
          },
        },
        {
          id: 'frase-de-golpe',
          kind: 'choice',
          prompt: 'Qual destas frases é um sinal de golpe?',
          options: [
            'Segue a ata da reunião de ontem, com os próximos passos.',
            'Responda em até 1 hora ou sua conta será bloqueada.',
            'Lembrete: o treinamento começa às 10h, na sala grande.',
          ],
          answer: 1,
          clues: [
            danger(1, 'Prazo curto mais ameaça. Quem precisa mesmo de você não ameaça bloquear sua conta.'),
          ],
          hint: {
            ask: 'Como eu reconheço a frase?',
            reply: [
              'Procure duas coisas juntas: um prazo muito curto e uma ameaça. Quando aparecem juntas, é pista forte.',
            ],
          },
        },
        {
          id: 'primeiro-passo',
          kind: 'choice',
          prompt: 'Um e-mail te deixou com pressa. Qual é o melhor primeiro passo?',
          options: [
            'Fazer o que ele pede logo, para resolver',
            'Parar e conferir por outro canal',
            'Responder o e-mail perguntando se é verdade',
          ],
          answer: 1,
          clues: [
            danger(1, 'A pressa é a pista. Pare antes de clicar.'),
            danger(
              2,
              'Responder o próprio e-mail é falar com quem mandou o golpe. Confira por um caminho que você já conhece.',
            ),
          ],
          hint: {
            ask: 'Responder perguntando não resolve?',
            reply: [
              'Se for golpe, quem responde é o golpista, e ele vai dizer que é verdade. Confira por outro caminho.',
            ],
          },
        },
      ],
    },
    {
      key: 'email-link',
      questions: [
        {
          id: 'assinatura-link',
          kind: 'spot',
          prompt: 'Toque na pista que mostra para onde o botão leva de verdade.',
          card: {
            channel: 'email',
            fromName: 'AssinaFácil',
            fromAddress: z('sender', 'no-reply@assinafacil-docs.net'),
            avatarColor: '#e08a2c',
            time: '13:47',
            subject: z('subject', 'Documento aguardando sua assinatura'),
            body: [['Você recebeu um contrato para assinar. ', z('deadline', 'O link expira hoje.')]],
            button: {
              label: 'Revisar documento',
              url: z('link', `https://${org.lookalike.trap('assinafacil-login.net')}/entrar`, 1),
            },
          },
          answer: ['link'],
          clues: [
            danger(1, `O link começa com ${org.domain}, mas quem manda é o final: assinafacil-login.net.`),
            danger(2, 'Na dúvida, abra o serviço digitando o endereço você mesmo, sem usar o botão.'),
          ],
          hint: {
            ask: 'Como eu vejo para onde o link leva?',
            reply: [
              'No computador, passe o mouse por cima do botão, sem clicar. No celular, toque e segure o link. O endereço aparece.',
              'Depois do https://, leia até a próxima barra. O final desse trecho é o dono do site.',
            ],
          },
        },
        {
          id: 'qual-link',
          kind: 'choice',
          prompt: `Qual destes links leva para o site da ${org.name}?`,
          options: [
            `https://${org.domain}/entrar`,
            `https://${org.lookalike.trap('login-seguro.net')}`,
            `https://${org.lookalike.hyphen('login')}/entrar`,
            `https://login.${typo}`,
          ],
          answer: 0,
          clues: [
            danger(
              1,
              `O que vale é o trecho entre o https:// e a próxima barra. Só no primeiro esse trecho é ${org.domain}.`,
            ),
            danger(2, `${org.lookalike.trap('login-seguro.net')} é do dono de login-seguro.net.`),
            danger(3, `${org.lookalike.hyphen('login')} e ${typo} só parecem com o nosso.`),
          ],
          hint: {
            ask: 'Todos têm o nome da empresa. Como escolher?',
            reply: [
              [
                'Depois do https://, leia até a próxima barra, ou até o fim se não tiver barra. Esse trecho precisa ser ',
                s(org.domain),
                ', ou terminar em ',
                s(`.${org.domain}`),
                ', com um ponto antes.',
              ],
            ],
          },
        },
        {
          id: 'arquivo-compartilhado',
          kind: 'judge',
          prompt: 'Alguém compartilhou um arquivo com você. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'NuvemBox',
            fromAddress: 'compartilhamento@nuvembox-arquivos.com',
            avatarColor: '#2f9e8f',
            time: '15:12',
            subject: 'Helena Prado compartilhou "Planejamento 2027.xlsx"',
            body: [['Para ver o arquivo, ', s(`entre com o e-mail e a senha da ${org.name}`, 1), '.']],
            button: { label: 'Abrir arquivo', url: s('https://nuvembox-visualizar.com/entrar', 2) },
          },
          answer: 'risky',
          clues: [
            danger(1, 'Para ver um arquivo, ele pede a senha da empresa numa página aberta pelo e-mail.'),
            danger(
              2,
              'O botão leva para nuvembox-visualizar.com, um nome diferente até do endereço de quem mandou.',
            ),
            danger(3, 'Arquivo inesperado? Pergunte a quem mandou, por outro canal.'),
          ],
          hint: {
            ask: 'O nome da Helena está certo. Isso não basta?',
            reply: [
              'Qualquer pessoa digita o nome de uma colega num e-mail. O que denuncia é pedir a senha da empresa numa página aberta pelo link.',
              'Para conferir, abra o serviço do jeito de sempre, pelo app ou pelo favorito, e procure o arquivo por lá.',
            ],
          },
        },
        {
          id: 'remetente-letra',
          kind: 'spot',
          prompt: 'Este e-mail tem uma pista em quem mandou. Toque nela.',
          card: {
            channel: 'email',
            fromName: `Segurança ${org.name}`,
            fromAddress: z('sender', `seguranca@${typo}`, 1),
            time: '09:58',
            subject: z('subject', 'Acesso estranho na sua conta'),
            body: [
              [
                z('greeting', 'Olá!'),
                ' Vimos um acesso de outro lugar. ',
                s('Confirme seus dados pelo botão abaixo.', 2),
              ],
            ],
            button: { label: 'Confirmar meus dados', url: `https://${typo}/confirmar` },
          },
          answer: ['sender'],
          clues: [
            danger(1, `${typo} tem uma letra trocada. Leia letra por letra.`),
            danger(2, 'Aviso de segurança de verdade não pede para você confirmar dados por um botão.'),
          ],
          hint: {
            ask: 'Onde está a pista?',
            reply: [
              [
                'Compare o endereço de quem mandou com ',
                s(org.domain),
                '. Leia devagar, uma letra de cada vez.',
              ],
            ],
          },
        },
        {
          id: 'pagina-de-senha',
          kind: 'choice',
          prompt: `Você clicou num link de e-mail e abriu uma página pedindo a senha da ${org.name}. O endereço não é o da tela de entrada que você usa todo dia. E agora?`,
          options: [
            'Digito a senha só para ver o que acontece',
            'Fecho a página e aviso a segurança',
            'Digito uma senha errada para testar',
          ],
          answer: 1,
          clues: [
            danger(
              1,
              org.reportEmail
                ? `Fechou sem digitar? Ótimo. Encaminhe o e-mail para ${org.reportEmail} mesmo assim: outras pessoas podem ter recebido o mesmo.`
                : 'Fechou sem digitar? Ótimo. Avise mesmo assim: outras pessoas podem ter recebido o mesmo e-mail.',
            ),
            danger(2, 'Se já digitou a senha, troque na hora e avise. Avisar rápido é o que mais ajuda.'),
          ],
          hint: {
            ask: 'E se eu já tiver digitado a senha?',
            reply: [
              org.reportEmail
                ? `Sem pânico. Troque a senha agora, entrando pelo caminho de sempre, e encaminhe o e-mail para ${org.reportEmail}. Quanto antes, melhor.`
                : 'Sem pânico. Troque a senha agora, entrando pelo caminho de sempre, e avise a segurança. Quanto antes, melhor.',
            ],
          },
        },
      ],
    },
    {
      key: 'email-attachment',
      questions: [
        {
          id: 'comprovante-zip',
          kind: 'spot',
          prompt: 'Toque no ponto mais perigoso deste e-mail.',
          card: {
            channel: 'email',
            fromName: 'LevaTudo Entregas',
            fromAddress: z('sender', 'avisos@levatudo-rastreio.com'),
            avatarColor: '#c0563b',
            time: '12:09',
            subject: z('subject', 'Não conseguimos entregar sua encomenda'),
            body: [
              [
                z('body', 'Tentamos entregar hoje e ninguém atendeu.'),
                ' Abra o comprovante anexo para reagendar.',
              ],
            ],
            attachment: z('attachment', 'comprovante_entrega.zip', 1),
          },
          answer: ['attachment'],
          clues: [
            danger(1, 'Arquivo .zip pode esconder um programa. Comprovante de entrega não precisa disso.'),
            danger(2, 'E você nem esperava uma entrega pelo e-mail do trabalho.'),
          ],
          hint: {
            ask: 'O que tem de perigoso num anexo?',
            reply: [
              'Alguns arquivos instalam programas quando você abre. Os mais comuns em golpe são .zip, .html, .exe e planilhas que pedem para habilitar conteúdo.',
            ],
          },
        },
        {
          id: 'nome-disfarcado',
          kind: 'choice',
          prompt: 'Qual destes anexos é o mais perigoso de abrir?',
          options: ['relatorio_mensal.pdf', 'nota_fiscal.pdf.exe', 'foto_do_evento.jpg'],
          answer: 1,
          clues: [
            danger(1, 'O nome termina em .exe, que é um programa. O ".pdf" no meio é disfarce.'),
            danger(2, 'O que vale é o final do nome, depois do último ponto.'),
          ],
          hint: {
            ask: 'Como eu sei o tipo do arquivo?',
            reply: [
              'Olhe o que vem depois do último ponto do nome. É isso que diz o que o arquivo é de verdade.',
            ],
          },
        },
        {
          id: 'apresentacao-combinada',
          kind: 'judge',
          prompt: 'Um colega mandou um anexo. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Caio Mendes',
            fromAddress: s(org.address('caio.mendes'), 1),
            time: '17:20',
            subject: 'Apresentação de ontem',
            body: [
              [
                'Oi! ',
                s('Como combinamos na reunião', 2),
                ', segue a apresentação. Qualquer dúvida, me chama.',
              ],
            ],
            attachment: s('apresentacao_projeto.pdf', 3),
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [
            safe(1, `O endereço termina em ${ours}.`),
            safe(2, 'Você esperava o arquivo: foi combinado na reunião.'),
            safe(3, 'É um PDF comum, sem pedido de senha nem pressa.'),
          ],
          hint: {
            ask: 'Todo anexo é perigoso?',
            reply: [
              'Não. Anexo esperado, de um endereço nosso, num formato comum, é trabalho normal. Desconfie do anexo que chega de surpresa.',
            ],
          },
        },
        {
          id: 'habilitar-conteudo',
          kind: 'judge',
          prompt: 'Uma planilha urgente. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Helena Prado',
            fromAddress: s('helena.prado.trabalho@caixapostal-online.com', 1),
            time: '08:47',
            subject: 'Planilha urgente',
            body: [['Abra a planilha e ', s('clique em "Habilitar conteúdo"', 2), ' para ver os números.']],
            attachment: s('numeros_urgente.xlsm', 3),
          },
          answer: 'risky',
          clues: [
            danger(1, 'Nome de colega, mas o endereço é de fora.'),
            danger(2, '"Habilitar conteúdo" liga programas escondidos na planilha. Não habilite.'),
            danger(3, '.xlsm é uma planilha com programa dentro.'),
          ],
          hint: {
            ask: 'O que é esse "Habilitar conteúdo"?',
            reply: [
              'É um botão que libera programas dentro do arquivo. Golpes pedem isso para instalar coisas no seu computador. Planilha normal abre sem isso.',
            ],
          },
        },
        {
          id: 'anexo-inesperado',
          kind: 'choice',
          prompt: 'Chegou um anexo que você não esperava, de um endereço conhecido. O que fazer?',
          options: [
            'Abrir, porque o endereço é de alguém que eu conheço',
            'Confirmar com quem mandou, por outro canal',
            'Abrir só no celular, que é mais seguro',
          ],
          answer: 1,
          clues: [
            danger(1, 'Contas são invadidas. O endereço conhecido pode estar nas mãos de outra pessoa.'),
            danger(2, 'Abrir no celular não deixa o arquivo seguro.'),
          ],
          hint: {
            ask: 'Se o endereço é conhecido, qual o risco?',
            reply: [
              'Quando uma conta é invadida, o golpista manda arquivos para todos os contatos dela. Por isso vale confirmar antes de abrir.',
            ],
          },
        },
      ],
    },
    {
      key: 'email-challenge',
      questions: [
        {
          id: 'caixa-de-entrada',
          kind: 'challenge',
          prompt: 'Marque todos os golpes desta caixa de entrada.',
          items: [
            {
              id: 'boleto',
              channel: 'email',
              from: `Financeiro ${org.name}`,
              detail: `financeiro@${billing}`,
              subject: 'Boleto vencido hoje',
              preview: 'Evite o bloqueio do seu acesso, pague até as 18h.',
              scam: true,
              clue: 1,
            },
            {
              id: 'apresentacao',
              channel: 'email',
              from: 'Caio Mendes',
              detail: org.address('caio.mendes'),
              subject: 'Apresentação de ontem',
              preview: 'Segue o arquivo que combinamos na reunião.',
              scam: false,
              clue: 2,
            },
            {
              id: 'assinatura',
              channel: 'email',
              from: 'AssinaFácil',
              detail: 'no-reply@assinafacil-docs.net',
              subject: 'Assine até as 18h',
              preview: `Entre com a senha da ${org.name} para assinar.`,
              scam: true,
              clue: 3,
            },
            {
              id: 'manutencao',
              channel: 'email',
              from: `Tecnologia ${org.name}`,
              detail: org.address('tecnologia'),
              subject: 'Manutenção no sábado',
              preview: 'O sistema de chamados fica fora do ar das 8h às 10h.',
              scam: false,
              clue: 4,
            },
          ],
          clues: [
            danger(1, 'Boleto: endereço parecido com o nosso e pressa.'),
            safe(2, 'Apresentação: colega, endereço nosso e arquivo combinado.'),
            danger(3, 'Assinatura: pede a senha da empresa só para assinar um documento.'),
            safe(4, 'Manutenção: só avisa, não pede nada.'),
          ],
          hint: {
            ask: 'Por onde eu começo?',
            reply: [
              'Para cada e-mail, olhe o endereço depois do @ e veja se ele pede senha, pagamento ou pressa. Pode haver mais de um golpe.',
            ],
          },
        },
        {
          id: 'inscricao-evento',
          kind: 'judge',
          prompt: 'Convite para um evento. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: `Eventos ${org.name}`,
            fromAddress: s(`eventos@${otherTld}`, 1),
            time: '10:15',
            subject: 'Garanta sua vaga no encontro anual',
            body: [
              [
                'As vagas acabam ',
                s('hoje', 2),
                '. Confirme sua inscrição ',
                s('com seu e-mail e senha', 3),
                '.',
              ],
            ],
            button: { label: 'Confirmar inscrição', url: `https://${otherTld}/inscricao` },
          },
          answer: 'risky',
          clues: [
            danger(1, `Termina em ${otherTld}, não em ${org.domain}.`),
            danger(2, 'Vaga que acaba hoje: pressa.'),
            danger(3, 'Inscrição em evento não pede sua senha.'),
          ],
          hint: {
            ask: 'Parece um evento da empresa mesmo.',
            reply: [
              ['Parece, e é essa a ideia. Confira o final do endereço: tem que ser ', s(org.domain), '.'],
            ],
          },
        },
        {
          id: 'duas-pistas',
          kind: 'spot',
          prompt: 'Este e-mail tem 2 pistas. Toque nas duas.',
          card: {
            channel: 'email',
            fromName: 'Suporte',
            fromAddress: z('sender', `suporte@${typo}`, 1),
            time: '16:44',
            subject: z('subject', 'Aviso sobre a sua senha'),
            body: [
              [
                z('greeting', 'Olá!'),
                ' Para continuar usando seu e-mail, mantenha sua senha atual pelo botão abaixo.',
              ],
            ],
            button: {
              label: 'Manter minha senha',
              url: z('link', `https://${org.lookalike.trap('senha-segura.net')}/manter`, 2),
            },
          },
          answer: ['sender', 'link'],
          clues: [
            danger(1, `${typo}: uma letra trocada no endereço.`),
            danger(2, 'O link termina em senha-segura.net, que não é o nosso.'),
          ],
          hint: {
            ask: 'Quais são as duas?',
            reply: [
              'Uma está em quem mandou. A outra está em para onde o botão leva. Toque nas duas e depois em verificar.',
            ],
          },
        },
        {
          id: 'reportar-ajuda',
          kind: 'choice',
          prompt: 'Você recebeu um golpe por e-mail e não clicou. O que ajuda mais o time?',
          options: [
            'Apagar e esquecer',
            'Reportar para a segurança',
            'Responder o golpista dizendo que descobriu',
          ],
          answer: 1,
          clues: [
            danger(1, 'Reportar ajuda a bloquear o golpe para todo mundo.'),
            safe(
              2,
              org.reportEmail
                ? `Para reportar, encaminhe o e-mail para ${org.reportEmail}.`
                : 'Para reportar, avise a segurança pelo canal de sempre.',
            ),
          ],
          hint: {
            ask: 'Por que reportar se eu não caí?',
            reply: [
              'O mesmo golpe costuma chegar para muita gente. Seu aviso ajuda a bloquear antes que alguém caia.',
            ],
          },
        },
        {
          id: 'reuniao-remarcada',
          kind: 'judge',
          prompt: 'Para fechar: golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Helena Prado',
            fromAddress: s(org.address('helena.prado'), 1),
            time: '11:30',
            subject: 'Reunião remarcada para 15h',
            body: [['Oi, mudei nossa reunião de hoje para as 15h, na mesma sala. ', s('Até lá!', 2)]],
          },
          answer: 'safe',
          rightTitle: 'Isso! Era seguro.',
          wrongTitle: 'Esse era seguro.',
          clues: [safe(1, `Endereço ${ours}.`), safe(2, 'Não pede clique, senha, pagamento nem arquivo.')],
          hint: {
            ask: 'Tem pegadinha?',
            reply: [
              'Use o roteiro: quem mandou, se tem pressa, se pede senha, pagamento, clique ou anexo. Se nada disso aparece, é seguro.',
            ],
          },
        },
      ],
    },
    {
      key: 'email-trophy',
      questions: [
        {
          id: 'compra-aprovada',
          kind: 'judge',
          prompt: 'Uma compra que você não fez. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Loja Vitrine',
            fromAddress: 'pedidos@vitrine-compras.store',
            avatarColor: '#8a5cc2',
            time: '21:06',
            subject: 'Compra de R$ 2.349,90 aprovada',
            body: [['Não reconhece essa compra? ', s('Cancele em até 30 minutos', 1), '.']],
            button: { label: 'Cancelar compra', url: s('https://vitrine-cancelamento.store/login', 2) },
          },
          answer: 'risky',
          clues: [
            danger(1, 'Susto mais prazo curto: a dupla clássica do golpe.'),
            danger(2, 'O botão leva para um login num site estranho.'),
            danger(3, 'Não reconhece a compra? Abra o site ou o app da loja você mesmo, sem usar o link.'),
          ],
          hint: {
            ask: 'E se a compra for real?',
            reply: [
              'Se for real, ela aparece quando você entra na loja pelo caminho de sempre. Não precisa do link do e-mail.',
            ],
          },
        },
        {
          id: 'qual-remetente',
          kind: 'choice',
          prompt: `Qual destes endereços é da ${org.name}?`,
          options: [
            `contato@${org.domain}`,
            `contato@${otherTld}`,
            `contato@${typo}`,
            `contato@${org.lookalike.hyphen('oficial')}`,
          ],
          answer: 0,
          clues: [
            safe(1, `Só no primeiro o que vem depois do @ é exatamente ${org.domain}.`),
            danger(
              2,
              `${otherTld} tem outro final. ${typo} tem uma letra trocada. ${org.lookalike.hyphen('oficial')} ganhou uma palavra a mais.`,
            ),
          ],
          hint: {
            ask: 'Estão todos parecidos.',
            reply: [
              ['Esse é o truque. Leia cada um depois do @ e compare com ', s(org.domain), '. Só um é igual.'],
            ],
          },
        },
        {
          id: 'conta-do-fornecedor',
          kind: 'judge',
          prompt: 'Do e-mail de uma colega do financeiro. Golpe ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Lúcia Fontes',
            fromAddress: org.address('lucia.fontes'),
            time: '09:20',
            subject: 'Fornecedor trocou de conta',
            body: [
              [
                s('O fornecedor mudou de banco. Pague a próxima nota na conta nova que vou te mandar', 1),
                ', ',
                s('hoje, sem falar com ele', 2),
                ', que ele está viajando.',
              ],
            ],
          },
          answer: 'risky',
          clues: [
            danger(
              1,
              'Mesmo de um endereço nosso, troca de conta para pagamento se confirma por telefone conhecido.',
            ),
            danger(2, '"Hoje" e "sem falar com ele" isolam você. A conta da colega pode ter sido invadida.'),
          ],
          hint: {
            ask: 'O endereço é nosso. Não é seguro?',
            reply: [
              'Contas são invadidas. Quando o pedido mexe com dinheiro, pressa e segredo, confirme com a pessoa por telefone ou ao vivo.',
            ],
          },
        },
        {
          id: 'roteiro-final',
          kind: 'choice',
          prompt: 'Qual é o roteiro certo antes de clicar num e-mail?',
          options: [
            'Ver se o assunto parece importante e urgente',
            'Conferir remetente, pressa, link e anexo',
            'Ver se o e-mail tem a logo da empresa',
          ],
          answer: 1,
          clues: [
            danger(1, 'Assunto e logo qualquer um copia.'),
            safe(2, 'Remetente, pressa, link e anexo: as quatro pistas desta unidade.'),
          ],
          hint: {
            ask: 'Qual era o roteiro mesmo?',
            reply: ['Quem mandou de verdade, se tem pressa, para onde o link leva e que anexo veio junto.'],
          },
        },
      ],
    },
  ]
}
