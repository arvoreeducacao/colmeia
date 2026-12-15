import { danger, s, safe } from '../build.js'
import type { Org } from '../org.js'
import type { LessonContent } from '../types.js'

export function incidentLessons(org: Org): LessonContent[] {
  const privacy = org.privacyEmail
    ? `o canal de privacidade (${org.privacyEmail})`
    : 'o canal de privacidade da empresa'
  const security = org.reportEmail ? `a segurança (${org.reportEmail})` : 'a segurança'
  const freeMailbox = 'caixapostal-online.com'
  const onFile = 'Responsável no cadastro'
  const notOnFile = 'Este número não está no cadastro'

  return [
    {
      key: 'incident-request',
      questions: [
        {
          id: 'erase-request',
          kind: 'chat',
          prompt: 'A mãe de um aluno escreveu no WhatsApp do atendimento. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Juliana Prado',
            contactDetail: onFile,
            messages: [
              { from: 'them', text: 'Oi! Meu filho, o Theo, saiu da escola em julho.', time: '10:14' },
              {
                from: 'them',
                text: [
                  s('Quero que vocês apaguem todos os dados dele', 1),
                  '. E quero saber o que vocês têm guardado.',
                ],
                time: '10:15',
              },
            ],
          },
          options: [
            'Pronto, já apaguei a conta dele aqui',
            'Isso não é com a gente, fale com a escola',
            'Recebi, e vou levar ao canal de privacidade',
          ],
          answer: 2,
          clues: [
            safe(
              1,
              'Ver e apagar os próprios dados é direito do titular. Quando é criança, quem pede é o responsável.',
            ),
            danger(
              2,
              'Apagar sozinho pode apagar o que a escola ou a lei mandam guardar, e não deixa registro.',
            ),
            danger(3, 'Mandar embora sem encaminhar é ignorar um direito. O pedido tem prazo de resposta.'),
            safe(4, `Leve o pedido a ${privacy}. Lá se confere quem é a pessoa e o que pode ser feito.`),
          ],
          hint: {
            ask: 'Por que eu não posso só apagar?',
            reply: [
              'Alguém precisa conferir que é a mãe mesmo, ver o que a escola precisa guardar e registrar a resposta.',
              'Isso é com o canal de privacidade. O seu papel é acolher e encaminhar.',
            ],
          },
        },
        {
          id: 'former-teacher',
          kind: 'choice',
          prompt: `Um ex-professor de uma escola cliente pede para ver todos os dados que a ${org.name} tem dele. Ele pode pedir isso?`,
          options: [
            'Sim, é um direito dele pela LGPD',
            'Não, ele não trabalha mais na escola',
            'Só se um advogado pedir por ele',
          ],
          answer: 0,
          clues: [
            safe(
              1,
              'Qualquer pessoa pode pedir para ver, corrigir ou apagar os próprios dados, e saber com quem foram compartilhados.',
            ),
            safe(2, `Leve o pedido a ${privacy}. A empresa tem prazo para responder.`),
            danger(3, 'Sair da escola não tira o direito. E ninguém precisa de advogado para pedir.'),
          ],
          hint: {
            ask: 'Que direitos são esses?',
            reply: [
              'Saber se a empresa tem dados seus, ver quais são, corrigir o que está errado, pedir para apagar e saber com quem foram compartilhados.',
            ],
          },
        },
        {
          id: 'who-answers',
          kind: 'choice',
          prompt: 'Chegou um pedido de dados de um titular. Quem responde?',
          options: [
            'Quem recebeu o pedido primeiro',
            'O canal de privacidade da empresa',
            'O time de tecnologia, que tem acesso',
          ],
          answer: 1,
          clues: [
            safe(1, 'Um canal só garante que todo pedido é registrado, conferido e respondido no prazo.'),
            danger(
              2,
              'Quem recebe acolhe e encaminha. Responder sozinho pode dar resposta errada ou fora do prazo.',
            ),
          ],
          hint: {
            ask: 'E se a pessoa insistir comigo?',
            reply: [
              'Diga que recebeu, que encaminhou e que a resposta vem do canal de privacidade. Isso já é atender bem.',
            ],
          },
        },
        {
          id: 'angry-requester',
          kind: 'chat',
          prompt: 'O pai respondeu assim. O que você manda?',
          card: {
            channel: 'whatsapp',
            contactName: 'Roberto Siqueira',
            contactDetail: onFile,
            messages: [
              { from: 'them', text: 'Já pedi para apagarem os dados da minha filha.', time: '18:02' },
              { from: 'them', text: [s('Se não apagarem hoje, vou denunciar vocês', 1), '.'], time: '18:02' },
            ],
          },
          options: [
            'Calma, vou apagar tudo agora mesmo',
            'Recebi e já encaminhei para quem responde',
            'Pode denunciar, isso não é problema meu',
          ],
          answer: 1,
          clues: [
            danger(1, 'Ameaça não muda o caminho. Apagar com pressa, sem conferir, pode piorar.'),
            safe(2, 'Acolha, encaminhe e deixe registrado. O canal de privacidade responde dentro do prazo.'),
          ],
          hint: {
            ask: 'E se ele denunciar mesmo?',
            reply: [
              'É direito dele. O que protege a empresa é o pedido ter sido encaminhado e respondido no prazo, não apagado às pressas.',
            ],
          },
        },
      ],
    },
    {
      key: 'incident-fake-guardian',
      questions: [
        {
          id: 'code-on-whatsapp',
          kind: 'chat',
          prompt: 'Chegou esta mensagem no WhatsApp do atendimento. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Mãe do Theo',
            contactDetail: '+55 11 90000-5531',
            notice: s(notOnFile, 3),
            messages: [
              {
                from: 'them',
                text: ['Oi! Sou a mãe do Theo, do ', s('5º B da Escola Modelo', 1), '.'],
                time: '19:42',
              },
              {
                from: 'them',
                text: [
                  'Ele esqueceu o código para entrar e tem lição hoje. ',
                  s('Me manda aqui? A professora não responde 🙏', 2),
                ],
                time: '19:42',
              },
            ],
          },
          options: [
            'Mando, ela sabe o nome e a turma dele',
            'Peço a data de nascimento dele e mando',
            'Mando só pelo contato que está no cadastro',
          ],
          answer: 2,
          clues: [
            danger(1, 'Nome, turma e escola qualquer um descobre numa foto de festa ou num grupo de pais.'),
            danger(2, 'Pressa e a professora "que não responde" servem para você não conferir.'),
            danger(3, 'O número não está no cadastro. Ele não prova quem está do outro lado.'),
            safe(
              4,
              'O código vai só para o contato do cadastro, ou para um professor da escola do aluno que também esteja cadastrado.',
            ),
          ],
          hint: {
            ask: 'E se for a mãe de verdade?',
            reply: [
              'Pode ser. Mandando pelo contato do cadastro, ou por um professor cadastrado da escola, a mãe de verdade recebe do mesmo jeito. Quem estiver fingindo, não.',
            ],
          },
        },
        {
          id: 'fake-school-email',
          kind: 'judge',
          prompt: 'Chegou este pedido de uma escola cliente. Arriscado ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Coordenação Escola Modelo',
            fromAddress: s(`coordenacao.escolamodelo@${freeMailbox}`, 1),
            avatarColor: '#5b6bd6',
            time: '08:05',
            subject: 'Urgente: reunião de pais',
            body: [
              'Bom dia! Temos reunião de pais amanhã cedo.',
              [
                s(
                  'Mandem hoje a lista de todas as turmas, com código de acesso e e-mail dos responsáveis',
                  2,
                ),
                '.',
              ],
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Endereço de caixa postal gratuita, não o domínio da escola.'),
            danger(2, 'Pede o código de acesso de todas as turmas de uma vez, com pressa.'),
            safe(3, 'Responda pelo contato da escola que já está no cadastro e confirme o pedido por lá.'),
          ],
          hint: {
            ask: 'Escola pede lista de aluno o tempo todo.',
            reply: [
              'Pede, e por isso o golpe imita a escola. Confira de onde veio e se o pedido faz sentido para uma reunião.',
            ],
          },
        },
        {
          id: 'guardian-on-file',
          kind: 'judge',
          prompt: 'E esta mensagem, arriscada ou segura?',
          card: {
            channel: 'whatsapp',
            contactName: 'Juliana Prado',
            contactDetail: s(onFile, 1),
            messages: [
              { from: 'them', text: 'Oi, aqui é a Juliana, mãe do Theo.', time: '20:10' },
              {
                from: 'them',
                text: [s('Consigo ver no app quantos livros ele leu este mês?', 2)],
                time: '20:10',
              },
            ],
          },
          answer: 'safe',
          clues: [
            safe(1, 'O contato é o mesmo do cadastro.'),
            safe(2, 'Ela não pede código nem dado de outra pessoa: quer ver o que é do próprio filho.'),
            safe(3, 'Mostre o caminho no app. Ajudar também é parte do cuidado.'),
          ],
          hint: {
            ask: 'Toda mãe que escreve é suspeita?',
            reply: [
              'Não. Confira se o contato é o do cadastro e se o pedido é sobre o próprio filho. Com isso certo, é só ajudar.',
            ],
          },
        },
        {
          id: 'other-child',
          kind: 'chat',
          prompt: 'A mesma mãe escreveu de novo. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Juliana Prado',
            contactDetail: onFile,
            messages: [
              {
                from: 'them',
                text: 'A Sofia, colega do Theo, está lendo muito mais que ele.',
                time: '20:31',
              },
              {
                from: 'them',
                text: [s('Me fala quantos livros ela leu e em que nível está?', 1), ' Quero comparar.'],
                time: '20:31',
              },
            ],
          },
          options: [
            'Falo, ela é responsável cadastrada',
            'Explico que só passo dados do Theo',
            'Mando um print do painel da turma',
          ],
          answer: 1,
          clues: [
            danger(1, 'Ela é responsável pelo Theo, não pela Sofia. Dado da Sofia é da família da Sofia.'),
            safe(2, 'Explique com gentileza: você só passa dados do filho dela.'),
            danger(3, 'O print do painel mostra a turma inteira. Aí são 30 crianças expostas, não uma.'),
          ],
          hint: {
            ask: 'Mas é só quantos livros ela leu.',
            reply: [
              'Ainda é dado da Sofia. Pense se a família da Sofia gostaria que outra pessoa recebesse isso.',
            ],
          },
        },
      ],
    },
    {
      key: 'incident-wrong-recipient',
      questions: [
        {
          id: 'wrong-school',
          kind: 'choice',
          prompt:
            'Você mandou a planilha de leitura da Escola Modelo para outra escola. Percebeu 10 minutos depois. O que faz primeiro?',
          options: [
            'Fico quieto, talvez ninguém abra',
            'Aviso o canal de privacidade agora',
            'Mando outro e-mail pedindo desculpas e pronto',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              `Avise ${privacy} contando o que foi, para quem e quando. Quanto antes, mais dá para fazer.`,
            ),
            danger(
              2,
              'Esconder é o que transforma um erro em incidente grave. A empresa tem prazo legal para avaliar e comunicar.',
            ),
            safe(
              3,
              'Depois, com a orientação do canal, peça à outra escola para apagar e confirmar por escrito.',
            ),
          ],
          hint: {
            ask: 'Vou levar bronca?',
            reply: ['Errar o envio acontece. O que não pode é esconder. Quem avisa rápido ajuda a resolver.'],
          },
        },
        {
          id: 'why-fast',
          kind: 'choice',
          prompt: 'Por que avisar rápido faz diferença num vazamento de dados?',
          options: [
            'Para achar logo quem foi o culpado',
            'A empresa tem 3 dias úteis para comunicar',
            'Depois de um mês o dado some sozinho',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'Quando o vazamento pode causar dano, a empresa precisa avisar a ANPD e as pessoas afetadas em até 3 dias úteis. O prazo conta de quando a empresa fica sabendo.',
            ),
            danger(2, 'Não é sobre achar culpado. É sobre proteger quem teve o dado exposto.'),
          ],
          hint: {
            ask: 'O que é a ANPD?',
            reply: ['É a Autoridade Nacional de Proteção de Dados, o órgão do governo que fiscaliza a LGPD.'],
          },
        },
        {
          id: 'already-deleted',
          kind: 'judge',
          prompt: 'O Caio te mandou isto. Arriscado ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Caio Mendes',
            contactDetail: 'Nos seus contatos',
            messages: [
              {
                from: 'them',
                text: [
                  'Ops, ',
                  s('mandei por engano a lista de responsáveis de uma turma para o fornecedor da gráfica', 1),
                  '.',
                ],
                time: '15:48',
              },
              {
                from: 'them',
                text: [s('Já pedi para ele apagar, então nem precisa avisar ninguém', 2), ', né?'],
                time: '15:49',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Dado pessoal foi para quem não devia. Isso é incidente, mesmo que pareça pequeno.'),
            danger(
              2,
              'Pedir para apagar é bom, mas não basta. Quem decide se é grave é o canal de privacidade.',
            ),
            safe(3, `Avise ${privacy} e conte o que já foi feito.`),
          ],
          hint: {
            ask: 'Se o fornecedor apagou, acabou, não?',
            reply: [
              'Talvez. Mas quem avalia o risco e decide o próximo passo é o canal de privacidade, não quem errou.',
            ],
          },
        },
        {
          id: 'password-on-fake-page',
          kind: 'choice',
          prompt: 'Você digitou sua senha numa página falsa. Sua conta abre dados de alunos. O que faz?',
          options: [
            'Troco a senha e aviso a segurança agora',
            'Espero para ver se acontece alguma coisa',
            'Só troco a senha, sem contar para ninguém',
          ],
          answer: 0,
          clues: [
            safe(1, `Troque a senha pelo caminho de sempre e avise ${security}.`),
            danger(
              2,
              'Com a sua senha, alguém pode ter visto dados de alunos. Isso também é incidente e precisa ser avaliado.',
            ),
          ],
          hint: {
            ask: 'Trocar a senha não resolve?',
            reply: [
              'Resolve dali para frente. A segurança precisa saber o que pode ter sido visto antes da troca.',
            ],
          },
        },
      ],
    },
    {
      key: 'incident-lost-device',
      questions: [
        {
          id: 'laptop-in-taxi',
          kind: 'choice',
          prompt:
            'Você esqueceu o notebook da empresa no táxi. Ele abre planilhas de alunos. O que faz primeiro?',
          options: [
            'Ligo para o taxista e espero',
            'Aviso a segurança agora mesmo',
            'Espero até amanhã para ver se aparece',
          ],
          answer: 1,
          clues: [
            safe(1, `Avise ${security} na hora. Eles bloqueiam o acesso antes que alguém use.`),
            danger(2, 'Esperar dá tempo para quem achou entrar nas suas contas.'),
            safe(3, 'Pode procurar o notebook também, mas depois de avisar.'),
          ],
          hint: {
            ask: 'E se eu achar o notebook em 1 hora?',
            reply: [
              'Ótimo, aí você avisa que achou. Acesso bloqueado se libera de novo. Dado vazado não volta.',
            ],
          },
        },
        {
          id: 'stolen-phone',
          kind: 'choice',
          prompt:
            'Roubaram o seu celular. Nele estão o e-mail da empresa e grupos de WhatsApp com escolas. Quem você avisa?',
          options: [
            'Só a operadora, para bloquear o chip',
            'A segurança da empresa e a operadora',
            'Ninguém, o celular tem senha',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'A segurança desconecta o e-mail e os sistemas. A operadora bloqueia o chip, para ninguém receber os seus códigos.',
            ),
            danger(2, 'Senha de tela ajuda, mas não garante. Avise mesmo assim.'),
          ],
          hint: {
            ask: 'O WhatsApp também importa?',
            reply: [
              'Importa. Com o chip, alguém pode entrar no seu WhatsApp e ler os grupos com pais e escolas.',
            ],
          },
        },
        {
          id: 'printed-list',
          kind: 'choice',
          prompt:
            'Você achou na impressora uma lista impressa com nome e telefone de responsáveis. O que faz?',
          options: [
            'Deixo lá, quem imprimiu volta para pegar',
            'Levo para quem imprimiu ou para a segurança',
            'Jogo no lixo comum, já que é só papel',
          ],
          answer: 1,
          clues: [
            safe(1, 'Papel também é dado pessoal. Entregue para quem imprimiu ou para a segurança.'),
            danger(
              2,
              'No lixo comum, a lista pode ser lida por qualquer um. Papel com dado vai para o picotador.',
            ),
          ],
          hint: {
            ask: 'Papel também conta?',
            reply: ['Conta. A LGPD vale para dado no computador e no papel.'],
          },
        },
        {
          id: 'leaving-company',
          kind: 'choice',
          prompt:
            'Você vai sair da empresa. Ao longo do tempo, baixou planilhas de escolas no seu notebook pessoal. O que faz?',
          options: [
            'Levo comigo, posso precisar depois',
            'Apago e aviso a segurança antes de sair',
            'Mando para meu e-mail pessoal, por garantia',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'O dado é das escolas e das famílias, não de quem trabalhou com ele. Apague e conte o que tinha.',
            ),
            danger(2, 'Levar dado da empresa é vazamento, mesmo sem a intenção de usar.'),
          ],
          hint: {
            ask: 'Mas fui eu que montei as planilhas.',
            reply: [
              'Você montou, mas os dados são dos alunos e das famílias. Eles confiaram na empresa, não numa pessoa.',
            ],
          },
        },
      ],
    },
    {
      key: 'incident-challenge',
      questions: [
        {
          id: 'incident-inbox',
          kind: 'challenge',
          prompt: 'Marque as situações arriscadas, que pedem aviso ao canal de privacidade ou à segurança.',
          items: [
            {
              id: 'sent-wrong',
              channel: 'email',
              from: 'Caio Mendes',
              detail: org.address('caio.mendes'),
              subject: 'Ops',
              preview:
                'Mandei a lista de alunos da Escola Modelo para outra escola sem querer. Já pedi para apagarem, deixa quieto.',
              scam: true,
              clue: 1,
            },
            {
              id: 'parent-app',
              channel: 'whatsapp',
              from: 'Juliana Prado',
              detail: onFile,
              preview: 'Consigo ver no app quantos livros o Theo leu este mês?',
              scam: false,
              clue: 2,
            },
            {
              id: 'fake-school',
              channel: 'email',
              from: 'Coordenação Escola Modelo',
              detail: `coordenacao.escolamodelo@${freeMailbox}`,
              subject: 'Urgente',
              preview: 'Mandem hoje a lista com o código de acesso de todas as turmas para este e-mail.',
              scam: true,
              clue: 3,
            },
            {
              id: 'lost-phone',
              channel: 'whatsapp',
              from: 'Lúcia Fontes',
              detail: 'Nos seus contatos',
              preview:
                'Perdi o celular ontem no metrô. Amanhã eu conto para a segurança, hoje estou sem tempo.',
              scam: true,
              clue: 4,
            },
            {
              id: 'network-report',
              channel: 'email',
              from: 'Marina Duarte',
              detail: org.address('marina.duarte'),
              subject: 'Relatório da rede',
              preview: 'Mandei para a Secretaria o total de livros lidos por escola, sem nome de aluno.',
              scam: false,
              clue: 5,
            },
          ],
          clues: [
            danger(
              1,
              'Engano de envio é incidente. Pedir para apagar é bom, mas o canal de privacidade precisa saber.',
            ),
            safe(2, 'Contato do cadastro e pergunta sobre o próprio filho. É só ajudar.'),
            danger(3, 'Caixa postal gratuita pedindo código de todas as turmas. Não responda e reporte.'),
            danger(4, 'Celular perdido se avisa na hora, não amanhã.'),
            safe(5, 'Total por escola, sem nome: ninguém é identificado.'),
          ],
          hint: {
            ask: 'Como eu decido?',
            reply: [
              'Pergunte: algum dado de pessoa foi, ou pode ir, para quem não devia? Se sim, avise. Se não, siga o trabalho.',
            ],
          },
        },
        {
          id: 'keep-it-secret',
          kind: 'chat',
          prompt: 'O Caio te mandou isto. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Caio Mendes',
            contactDetail: 'Nos seus contatos',
            messages: [
              {
                from: 'them',
                text: 'Mandei sem querer a planilha de uma escola para o fornecedor da gráfica 😬',
                time: '17:55',
              },
              { from: 'them', text: [s('Não conta para ninguém, tá? Eu resolvo.', 1)], time: '17:55' },
            ],
          },
          options: [
            'Tá bom, fica entre a gente',
            'Vamos avisar o canal de privacidade',
            'Apaga o e-mail enviado que some',
          ],
          answer: 1,
          clues: [
            danger(1, 'Esconder um incidente deixa as famílias sem proteção e a empresa fora do prazo.'),
            safe(2, 'Ajude o colega a avisar. Avisar rápido é o que mais ajuda a resolver.'),
            danger(3, 'Apagar da caixa de saída não apaga da caixa do fornecedor.'),
          ],
          hint: {
            ask: 'Mas foi o colega que errou.',
            reply: ['Foi. E agora você também sabe. Ajudar é ir junto avisar, não guardar segredo.'],
          },
        },
      ],
    },
    {
      key: 'incident-trophy',
      questions: [
        {
          id: 'erase-path',
          kind: 'choice',
          prompt: 'Uma mãe pede para apagar os dados do filho. Qual é o caminho?',
          options: [
            'Apago tudo na hora pelo painel',
            'Encaminho ao canal de privacidade',
            'Digo que isso não dá para fazer',
          ],
          answer: 1,
          clues: [
            safe(1, 'Quem recebe acolhe e encaminha. O canal de privacidade confere e responde no prazo.'),
            danger(
              2,
              'Apagar sozinho ou dizer não sem consultar ignora um direito e o que a lei manda guardar.',
            ),
          ],
          hint: {
            ask: 'Qual é o meu papel nisso?',
            reply: ['Acolher, encaminhar e avisar a pessoa que a resposta vem do canal de privacidade.'],
          },
        },
        {
          id: 'new-number-sms',
          kind: 'judge',
          prompt: 'Chegou este SMS no celular do atendimento. Arriscado ou seguro?',
          card: {
            channel: 'sms',
            contactName: '+55 11 90000-7710',
            notice: s(notOnFile, 1),
            messages: [
              {
                from: 'them',
                text: [
                  'Sou o pai da Sofia, do 2º A. ',
                  s('Troquei de número. Me manda o código dela por aqui?', 2),
                ],
                time: '21:05',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'O número não está no cadastro.'),
            danger(
              2,
              '"Troquei de número" e pedido de código: é o mesmo truque do número novo da unidade de WhatsApp.',
            ),
            safe(
              3,
              'Mande o código só para o contato do cadastro, ou para um professor cadastrado da escola da Sofia.',
            ),
          ],
          hint: {
            ask: 'E se ele trocou mesmo de número?',
            reply: ['Então a escola atualiza o cadastro, e o código vai pelo contato novo depois disso.'],
          },
        },
        {
          id: 'first-step',
          kind: 'choice',
          prompt: 'Um dado pessoal foi para a pessoa errada. Qual é a primeira coisa a fazer?',
          options: [
            'Avisar o canal de privacidade',
            'Esperar para ver se alguém reclama',
            'Apagar o e-mail da caixa de saída',
          ],
          answer: 0,
          clues: [
            safe(1, 'Avise na hora. O prazo da empresa começa quando ela fica sabendo.'),
            danger(2, 'Esperar e apagar rastro só tiram tempo de quem precisa proteger as famílias.'),
          ],
          hint: {
            ask: 'E se for pouca coisa?',
            reply: ['Quem decide se é pouca coisa é o canal de privacidade. O seu papel é contar.'],
          },
        },
        {
          id: 'sensitive-one',
          kind: 'choice',
          prompt: 'Qual destes é dado sensível?',
          options: [
            'A escola em que o aluno estuda',
            'O diagnóstico de dislexia dele',
            'O livro preferido do aluno no ano',
          ],
          answer: 1,
          clues: [
            safe(1, 'Diagnóstico é dado de saúde, um dado sensível. Pede o máximo de cuidado.'),
            danger(2, 'Escola e livro preferido são dados pessoais, mas não sensíveis.'),
          ],
          hint: {
            ask: 'Qual é a diferença?',
            reply: [
              'Dado sensível é o que pode levar a discriminação: saúde, religião, origem racial, biometria, vida sexual, opinião política.',
            ],
          },
        },
        {
          id: 'share-grades',
          kind: 'choice',
          prompt: 'Você precisa mandar as notas de leitura de uma turma para a professora. Como manda?',
          options: [
            'Link aberto no grupo dos professores',
            'Arquivo compartilhado só com o e-mail dela',
            'Print da tela no WhatsApp pessoal dela',
          ],
          answer: 1,
          clues: [
            safe(1, 'Só para quem precisa, pelo sistema da empresa.'),
            danger(2, 'Link aberto e WhatsApp pessoal tiram o controle de quem vê.'),
          ],
          hint: {
            ask: 'O grupo é só de professores.',
            reply: ['Mas nem todo professor do grupo dá aula para essa turma. Mande só para quem precisa.'],
          },
        },
      ],
    },
  ]
}
