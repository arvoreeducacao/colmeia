import { danger, s, safe, z } from '../build.js'
import type { Org } from '../org.js'
import type { LessonContent } from '../types.js'

export function dataLessons(org: Org): LessonContent[] {
  const privacy = org.privacyEmail
    ? `o canal de privacidade (${org.privacyEmail})`
    : 'o canal de privacidade da empresa'
  const freeMailbox = 'caixapostal-online.com'

  return [
    {
      key: 'data-personal',
      questions: [
        {
          id: 'student-code',
          kind: 'choice',
          prompt: 'Qual destes é dado pessoal?',
          options: [
            'O CNPJ da escola',
            'O código de acesso de um aluno',
            'O total de livros lidos pela rede',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'O código de acesso leva a um aluno: com ele dá para entrar na conta e ver nome, turma e o que ele leu. Tudo que aponta para uma pessoa é dado pessoal.',
            ),
            danger(2, 'CNPJ é de empresa, não de pessoa. A LGPD protege pessoas.'),
            danger(
              3,
              'O total da rede inteira não aponta para ninguém. Se desse para descobrir quem é, aí viraria dado pessoal.',
            ),
          ],
          hint: {
            ask: 'Código de acesso é dado pessoal? É só um monte de letras.',
            reply: [
              'É, porque com ele dá para chegar num aluno.',
              'Se uma informação leva a uma pessoa, ela é dado pessoal, mesmo sem o nome.',
            ],
          },
        },
        {
          id: 'voice-no-name',
          kind: 'choice',
          prompt:
            'A professora mandou o áudio de um aluno lendo em voz alta, com a turma no nome do arquivo e sem o nome dele. Isso é dado pessoal?',
          options: [
            'Não, porque não tem o nome do aluno',
            'Sim, a voz e a turma levam até ele',
            'Só depois que o áudio for publicado',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'Voz, rosto e foto identificam alguém, mesmo sem o nome. Junto com a turma, fica fácil saber quem é.',
            ),
            danger(2, 'Tirar o nome não basta. Dado pessoal é o que leva a uma pessoa, com ou sem nome.'),
            danger(
              3,
              'O áudio já é dado pessoal antes de sair para qualquer lugar. Publicar só aumenta o estrago.',
            ),
          ],
          hint: {
            ask: 'Sem o nome não fica anônimo?',
            reply: [
              'Nem sempre. Quem conhece a turma reconhece a voz.',
              'Anônimo de verdade é quando ninguém consegue voltar até a pessoa.',
            ],
          },
        },
        {
          id: 'most-care',
          kind: 'choice',
          prompt: 'Qual destes dados pede mais cuidado?',
          options: [
            'O e-mail de um professor',
            'O laudo médico de um aluno',
            'A turma de um aluno do 5º ano',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'Laudo é dado de saúde. A lei chama de dado sensível: se vaza, pode expor a criança e levar a discriminação.',
            ),
            danger(2, 'E-mail e turma também são dados pessoais e pedem cuidado. O laudo pede ainda mais.'),
          ],
          hint: {
            ask: 'O que é dado sensível?',
            reply: [
              'É o dado que pode levar a discriminação: saúde, religião, origem racial, biometria, vida sexual, opinião política.',
              'Com ele, só quem precisa vê, e nunca fora dos sistemas da empresa.',
            ],
          },
        },
        {
          id: 'network-summary',
          kind: 'judge',
          prompt:
            'O Caio vai mandar este e-mail para a secretaria que contratou a plataforma. Arriscado ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Caio Mendes',
            fromAddress: org.address('caio.mendes'),
            avatarColor: '#2f8f6b',
            time: '15:20',
            subject: 'Resumo de leitura do semestre',
            body: [
              'Olá! Segue o resumo do semestre.',
              [
                s('62% dos alunos da rede leram 3 livros ou mais', 1),
                '. ',
                s('O relatório vai com números por escola, sem nome de aluno', 2),
                '.',
              ],
            ],
          },
          answer: 'safe',
          clues: [
            safe(1, 'Um número da rede inteira não aponta para nenhum aluno.'),
            safe(2, 'Sem nome, sem código e sem turma: ninguém é identificado.'),
            safe(3, 'Vai para quem contratou a plataforma, pelo canal de sempre.'),
          ],
          hint: {
            ask: 'Todo relatório sobre aluno é arriscado?',
            reply: [
              'Não. Número da rede ou da escola inteira não aponta para ninguém. O risco é quando dá para saber quem é quem.',
            ],
          },
        },
      ],
    },
    {
      key: 'data-children',
      questions: [
        {
          id: 'class-photo-post',
          kind: 'judge',
          prompt: 'A Lúcia quer postar isto no perfil da empresa numa rede social. Arriscado ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Lúcia Fontes',
            contactDetail: 'Nos seus contatos',
            messages: [
              {
                from: 'them',
                text: 'Olha que lindo! A turma do 3º ano com o livro que eles escreveram 😍',
                time: '11:02',
              },
              {
                from: 'them',
                text: [
                  'Vou postar no Instagram da empresa. ',
                  s('Dá para ver o rosto e o nome de cada criança no crachá', 1),
                  '.',
                ],
                time: '11:02',
              },
              {
                from: 'them',
                text: [s('Não pedi autorização, mas a escola é nossa cliente', 2), ', então tudo bem.'],
                time: '11:03',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Rosto e nome juntos identificam cada criança para qualquer pessoa na internet.'),
            danger(
              2,
              'Ser cliente não autoriza. Foto de criança em post pede autorização dos responsáveis, que a escola consegue.',
            ),
            safe(3, 'Dá para postar o livro, ou a foto sem rosto e sem nome.'),
          ],
          hint: {
            ask: 'É uma foto bonita, não um vazamento.',
            reply: [
              'É bonita, e é dado de criança. Pense em quem vai ver o post e no que essa pessoa fica sabendo de cada aluno.',
            ],
          },
        },
        {
          id: 'best-interest',
          kind: 'choice',
          prompt: 'Por que dado de aluno pede mais cuidado do que dado de adulto?',
          options: [
            'Porque a escola é quem paga a plataforma',
            'Porque a lei pede o melhor interesse da criança',
            'Porque dado de criança não é dado pessoal',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'A LGPD tem um artigo só para criança e adolescente: todo uso do dado tem que ser no melhor interesse deles.',
            ),
            safe(2, 'Criança não escolhe o que acontece com o próprio dado e sofre mais quando ele vaza.'),
            danger(3, 'Dado de criança é dado pessoal, e com proteção extra.'),
          ],
          hint: {
            ask: 'O que muda no meu dia a dia?',
            reply: [
              'Antes de mandar, mostrar ou guardar dado de aluno, pergunte: isso é bom para o aluno, ou só é mais prático para mim?',
            ],
          },
        },
        {
          id: 'diagnosis-in-group',
          kind: 'judge',
          prompt: 'Mensagem no grupo do time de atendimento, com 14 pessoas. Arriscado ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Grupo Atendimento',
            contactDetail: '14 participantes',
            messages: [
              {
                from: 'them',
                text: ['Caio: a mãe do ', s('Theo Lima, do 4º A da Escola Modelo', 1), ', ligou de novo.'],
                time: '16:40',
              },
              {
                from: 'them',
                text: [
                  'Caio: ela disse que ',
                  s('ele tem TDAH e mandou o laudo, segue o print', 2),
                  '. É para a gente ajustar a leitura dele.',
                ],
                time: '16:41',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Nome completo, turma e escola: todo mundo no grupo sabe de quem se trata.'),
            danger(
              2,
              'Diagnóstico é dado de saúde, o mais sensível. Num grupo, ele chega a quem não precisa saber.',
            ),
            safe(3, 'Registre no chamado, que só quem atende vê, e escreva só o que a tarefa pede.'),
          ],
          hint: {
            ask: 'O grupo é só do time. Qual é o problema?',
            reply: [
              'Pense em quantas pessoas leem o grupo e quantas precisam desse laudo para resolver o caso.',
            ],
          },
        },
        {
          id: 'essays-campaign',
          kind: 'choice',
          prompt:
            'Uma escola sugeriu usar as redações dos alunos numa campanha de marketing da empresa. O que você faz?',
          options: [
            'Uso, porque a escola já é cliente',
            'Levo ao canal de privacidade antes',
            'Uso só as redações com nota alta',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              `Usar o texto da criança em propaganda é outra finalidade. Precisa de base legal e de autorização dos responsáveis. Leve a ${privacy} antes.`,
            ),
            danger(2, 'Ser cliente não libera o dado do aluno para qualquer uso.'),
            danger(3, 'Nota alta não muda nada: o texto continua sendo da criança.'),
          ],
          hint: {
            ask: 'Mas é uma homenagem aos alunos.',
            reply: [
              'Pode ser ótimo, e pode dar certo. Só que quem decide como fazer é o canal de privacidade, junto com a escola e os responsáveis.',
            ],
          },
        },
      ],
    },
    {
      key: 'data-minimum',
      questions: [
        {
          id: 'whole-sheet',
          kind: 'spot',
          prompt:
            'A coordenadora da Escola Modelo pediu só nome e turma de quem não entrou na plataforma. Toque nas 2 coisas que sobram no e-mail do Caio.',
          card: {
            channel: 'email',
            fromName: 'Caio Mendes',
            fromAddress: z('sender', org.address('caio.mendes')),
            avatarColor: '#2f8f6b',
            time: '10:05',
            subject: z('subject', 'Alunos sem login'),
            body: [
              [z('hello', 'Oi, Renata! Segue a lista que você pediu.')],
              [
                z('sheet', 'Mandei a planilha completa, com CPF e telefone dos responsáveis', 1),
                ', ',
                z('note', 'caso ajude.'),
              ],
              [
                z('cc', 'Copiei aqui as coordenadoras das outras 12 escolas da rede', 2),
                ' para ganhar tempo.',
              ],
            ],
          },
          answer: ['sheet', 'cc'],
          clues: [
            danger(
              1,
              'A escola pediu nome e turma. CPF e telefone dos pais não servem para nada aqui, e viajam junto.',
            ),
            danger(2, 'As outras 12 escolas recebem a lista de alunos de uma escola que não é delas.'),
            safe(3, 'Mande só as colunas pedidas, só para quem pediu.'),
          ],
          hint: {
            ask: 'Mandar a mais não é ajudar?',
            reply: [
              'Com dado pessoal, não. Cada coluna a mais é mais coisa para vazar.',
              'Leia o pedido e veja o que a escola precisa de verdade.',
            ],
          },
        },
        {
          id: 'blind-copy',
          kind: 'choice',
          prompt:
            'Você vai avisar 40 famílias de uma mudança no app, num e-mail só. Onde coloca os endereços?',
          options: [
            'Todos os 40 no campo Para',
            'No campo Cco, a cópia oculta',
            'No campo Cc, para todos verem',
          ],
          answer: 1,
          clues: [
            safe(1, 'Na cópia oculta (Cco), cada família recebe sem ver o e-mail das outras.'),
            danger(
              2,
              'No Para ou no Cc, as 40 famílias recebem os e-mails umas das outras. Isso já é expor dado pessoal.',
            ),
          ],
          hint: {
            ask: 'Que diferença faz o campo?',
            reply: ['No Para e no Cc, todo mundo vê todo mundo. No Cco, cada um só vê o próprio endereço.'],
          },
        },
        {
          id: 'screenshot-to-all',
          kind: 'judge',
          prompt: 'A Lúcia mandou isto para a lista da empresa toda. Arriscado ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Lúcia Fontes',
            fromAddress: org.address('lucia.fontes'),
            avatarColor: '#c27c4e',
            time: '09:47',
            subject: 'Erro na tela de leitura',
            body: [
              'Pessoal, olha esse erro.',
              [s('Segue o print da tela do aluno, com nome completo, escola e código de acesso', 1), '.'],
              [s('Mandei para a empresa toda', 2), ' para ver se alguém já viu isso.'],
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Nome, escola e código de acesso: com o print, qualquer um entra na conta da criança.'),
            danger(2, 'A empresa toda não precisa desses dados para resolver o erro.'),
            safe(3, 'Corte ou borre o print antes, e mande só para quem vai resolver.'),
          ],
          hint: {
            ask: 'Mas o print ajuda a achar o erro.',
            reply: [
              'Ajuda, e dá para ajudar sem expor ninguém. O que o time precisa ver no print: o erro ou o nome do aluno?',
            ],
          },
        },
        {
          id: 'signup-form',
          kind: 'choice',
          prompt:
            'Você está montando o formulário de inscrição de um evento para professores. O que pergunta?',
          options: [
            'Nome, e-mail, escola e o que o evento usa',
            'Nome, e-mail, CPF, RG e endereço completo',
            'Tudo o que der, vai que serve um dia',
          ],
          answer: 0,
          clues: [
            safe(1, 'Pergunte só o que vai usar. Dado que você não coleta é dado que não vaza.'),
            danger(2, '"Vai que serve" não é motivo. A lei pede uma finalidade para cada dado.'),
          ],
          hint: {
            ask: 'Que mal faz ter o CPF?',
            reply: ['Se o evento não usa o CPF, ele só fica guardado esperando um vazamento.'],
          },
        },
      ],
    },
    {
      key: 'data-storage',
      questions: [
        {
          id: 'drive-link',
          kind: 'choice',
          prompt:
            'Você precisa mandar a planilha de alunos de uma escola para a coordenadora. Como compartilha o arquivo no Drive?',
          options: [
            'Link aberto para qualquer pessoa com o link',
            'Compartilho só com o e-mail da coordenadora',
            'Baixo e mando pelo meu WhatsApp pessoal',
          ],
          answer: 1,
          clues: [
            safe(1, 'Compartilhado com o e-mail dela: só ela abre, e dá para tirar o acesso depois.'),
            danger(2, 'Link aberto é encaminhado, vai parar em grupo, e qualquer um que tiver o link abre.'),
            danger(
              3,
              'WhatsApp pessoal tira o arquivo dos sistemas da empresa. Ninguém consegue apagar depois.',
            ),
          ],
          hint: {
            ask: 'Link aberto é tão ruim assim?',
            reply: [
              'É um jeito comum de dado vazar sem ninguém perceber. O link não sabe quem está abrindo.',
            ],
          },
        },
        {
          id: 'ai-summary',
          kind: 'choice',
          prompt:
            'Você quer que uma IA resuma as notas de leitura de uma turma, com o nome dos alunos. O que faz?',
          options: [
            'Colo a lista no app de IA do meu celular',
            'Uso só a ferramenta que a empresa aprovou',
            'Colo tudo e apago a conversa no app depois',
          ],
          answer: 1,
          clues: [
            safe(
              1,
              'Ferramenta aprovada tem contrato que diz o que ela faz com o dado. App pessoal pode guardar e usar o que você colou.',
            ),
            danger(2, 'Apagar a conversa no app não apaga o que já foi para a empresa da IA.'),
            safe(3, 'Se der, tire os nomes antes: para resumir notas, a IA não precisa saber quem é quem.'),
          ],
          hint: {
            ask: 'IA de fora é proibida?',
            reply: [
              'Com dado pessoal, use só a que a empresa aprovou. Colar numa IA qualquer é mandar o dado para outra empresa, sem contrato.',
            ],
          },
        },
        {
          id: 'family-laptop',
          kind: 'judge',
          prompt: 'O Caio contou como trabalhou de casa ontem. Arriscado ou seguro?',
          card: {
            channel: 'whatsapp',
            contactName: 'Caio Mendes',
            contactDetail: 'Nos seus contatos',
            messages: [
              {
                from: 'them',
                text: ['Ontem trabalhei no ', s('notebook da família, que todo mundo em casa usa', 1), '.'],
                time: '08:31',
              },
              {
                from: 'them',
                text: [s('Baixei a lista de alunos da rede nele', 2), ' e deixei lá para continuar hoje.'],
                time: '08:32',
              },
            ],
          },
          answer: 'risky',
          clues: [
            danger(1, 'Outras pessoas usam esse computador, e ele não tem as proteções da empresa.'),
            danger(2, 'A lista fica baixada num lugar que a empresa não controla, por tempo indeterminado.'),
            safe(3, 'Use o equipamento da empresa e trabalhe no arquivo direto no Drive, sem baixar.'),
          ],
          hint: {
            ask: 'É o computador de casa. Ninguém vai mexer.',
            reply: ['Pense em quem mais usa esse computador e por quanto tempo a lista vai ficar lá.'],
          },
        },
        {
          id: 'task-done',
          kind: 'choice',
          prompt: 'Você terminou a importação de alunos de uma escola. O que faz com a planilha que baixou?',
          options: [
            'Guardo em Downloads, vai que eu preciso',
            'Apago do computador, o original fica no Drive',
            'Mando para o meu e-mail, por garantia',
          ],
          answer: 1,
          clues: [
            safe(1, 'Acabou a tarefa, acabou a cópia. Dado guardado sem motivo só espera um vazamento.'),
            danger(2, 'Cópias em Downloads e no e-mail se espalham, e ninguém lembra de apagar.'),
          ],
          hint: {
            ask: 'E se eu precisar de novo?',
            reply: [
              'O original continua no lugar certo, no Drive ou no sistema. É de lá que você pega de novo.',
            ],
          },
        },
      ],
    },
    {
      key: 'data-challenge',
      questions: [
        {
          id: 'data-inbox',
          kind: 'challenge',
          prompt: 'Marque todas as situações arriscadas. Tem e-mail e WhatsApp misturados.',
          items: [
            {
              id: 'open-link',
              channel: 'email',
              from: 'Caio Mendes',
              detail: org.address('caio.mendes'),
              subject: 'Lista da Escola Modelo',
              preview:
                'Deixei a planilha aberta para qualquer pessoa com o link. Fica mais fácil para todo mundo.',
              scam: true,
              clue: 1,
            },
            {
              id: 'network-total',
              channel: 'email',
              from: 'Lúcia Fontes',
              detail: org.address('lucia.fontes'),
              subject: 'Resumo da rede',
              preview: 'Segue o total de livros lidos por escola, sem nome de aluno.',
              scam: false,
              clue: 2,
            },
            {
              id: 'group-print',
              channel: 'whatsapp',
              from: 'Grupo Atendimento',
              detail: '14 participantes',
              preview: 'Print da tela do aluno com nome e código, para vocês verem o erro.',
              scam: true,
              clue: 3,
            },
            {
              id: 'blind-copy',
              channel: 'email',
              from: 'Marina Duarte',
              detail: org.address('marina.duarte'),
              subject: 'Aviso às famílias',
              preview: 'Mandei o aviso com os e-mails das famílias em cópia oculta.',
              scam: false,
              clue: 4,
            },
            {
              id: 'phone-ai',
              channel: 'whatsapp',
              from: 'Caio Mendes',
              detail: 'Nos seus contatos',
              preview: 'Colei a lista da turma no app de IA do meu celular para resumir. Ficou ótimo!',
              scam: true,
              clue: 5,
            },
          ],
          clues: [
            danger(1, 'Link aberto: qualquer um que tiver o link vê a lista.'),
            safe(2, 'Total por escola, sem nome: ninguém é identificado.'),
            danger(3, 'Print com nome e código num grupo de 14 pessoas.'),
            safe(4, 'Cópia oculta: cada família vê só o próprio e-mail.'),
            danger(5, 'Lista de alunos num app de IA pessoal, fora dos sistemas da empresa.'),
          ],
          hint: {
            ask: 'Por onde eu começo?',
            reply: [
              'Em cada mensagem, pergunte: aparece dado de alguém? Quem mais vai ver? Precisava ir tudo isso? Pode haver mais de um risco.',
            ],
          },
        },
        {
          id: 'lunch-break',
          kind: 'choice',
          prompt: 'Você vai almoçar e a planilha de alunos está aberta na tela. O que faz?',
          options: [
            'Deixo aberta, volto em meia hora',
            'Bloqueio a tela antes de levantar',
            'Abaixo a tampa até a metade',
          ],
          answer: 1,
          clues: [
            safe(1, 'Tela bloqueada: quem passar não vê nada, e ninguém usa a sua conta.'),
            danger(2, 'Tela aberta mostra os dados para quem passar e deixa a sua conta livre.'),
          ],
          hint: {
            ask: 'Nem no escritório?',
            reply: ['Nem lá. Tem visita, gente de fora e colega que não precisa ver aquela lista.'],
          },
        },
        {
          id: 'office-call',
          kind: 'judge',
          prompt: 'Você atendeu esta ligação. Arriscado ou seguro?',
          card: {
            channel: 'call',
            callerName: 'Secretaria de Educação',
            callerNumber: '+55 11 90000-2287',
            lines: [
              'Bom dia, aqui é da Secretaria de Educação.',
              [s('Preciso da lista de todos os alunos da rede, com endereço e telefone, ainda hoje', 1), '.'],
              [s(`Pode mandar para este e-mail pessoal mesmo: gabinete.sec@${freeMailbox}`, 2), '.'],
            ],
          },
          answer: 'risky',
          clues: [
            danger(
              1,
              'Pedido grande de dado, com pressa, por telefone. Ninguém confirmou quem está ligando.',
            ),
            danger(
              2,
              'E-mail de caixa postal gratuita, fora do domínio do governo. Dado de aluno não vai para endereço solto.',
            ),
            safe(
              3,
              `Pedido de dado por órgão público vai para ${privacy}, que confirma pelo contato oficial.`,
            ),
          ],
          hint: {
            ask: 'Mas é da Secretaria, eles são o cliente.',
            reply: [
              'Talvez sejam. Quem confirma é o canal de privacidade, pelo contato oficial da Secretaria, não pelo número que ligou.',
            ],
          },
        },
      ],
    },
    {
      key: 'data-trophy',
      questions: [
        {
          id: 'not-personal',
          kind: 'choice',
          prompt: 'Qual destes NÃO é dado pessoal?',
          options: [
            'A foto de um aluno lendo um livro',
            'A média de leitura da rede',
            'O e-mail da mãe de um aluno',
          ],
          answer: 1,
          clues: [
            safe(1, 'A média da rede inteira não aponta para ninguém.'),
            danger(2, 'Foto e e-mail apontam para uma pessoa. São dados pessoais.'),
          ],
          hint: {
            ask: 'Foto é dado pessoal?',
            reply: ['É. Um rosto identifica alguém, com ou sem nome.'],
          },
        },
        {
          id: 'shared-right',
          kind: 'judge',
          prompt: 'O Caio vai mandar este e-mail. Arriscado ou seguro?',
          card: {
            channel: 'email',
            fromName: 'Caio Mendes',
            fromAddress: org.address('caio.mendes'),
            avatarColor: '#2f8f6b',
            time: '14:12',
            subject: 'Alunos sem login',
            body: [
              'Oi, Renata! Como você pediu:',
              [
                s('compartilhei a planilha só com o seu e-mail', 1),
                ', ',
                s('com nome e turma de quem ainda não entrou', 2),
                '.',
              ],
            ],
          },
          answer: 'safe',
          clues: [
            safe(1, 'Compartilhado só com quem pediu.'),
            safe(2, 'Só as colunas que a escola pediu, nada a mais.'),
          ],
          hint: {
            ask: 'Mandar lista de aluno é sempre arriscado?',
            reply: ['Não. É seguro quando vai só para quem precisa, com só o que a tarefa pede.'],
          },
        },
        {
          id: 'autism-note',
          kind: 'choice',
          prompt: 'Uma mãe conta que o filho é autista e pede ajuda com o app. Onde você registra isso?',
          options: [
            'No chamado, só o necessário para ajudar',
            'No grupo do time, para todos saberem',
            'Numa planilha minha, para não esquecer',
          ],
          answer: 0,
          clues: [
            safe(1, 'O chamado é o lugar certo: só quem atende vê, e fica registrado.'),
            danger(
              2,
              'Diagnóstico é dado de saúde. Num grupo ou numa planilha solta, ele chega a quem não precisa.',
            ),
          ],
          hint: {
            ask: 'Posso anotar o diagnóstico?',
            reply: [
              'Só se for preciso para ajudar, e só no chamado. Muitas vezes basta anotar o que a criança precisa, sem o diagnóstico.',
            ],
          },
        },
        {
          id: 'colleague-wants-all',
          kind: 'chat',
          prompt:
            'O Caio pede no WhatsApp. O cadastro que ele vai fazer usa só nome e turma. O que você responde?',
          card: {
            channel: 'whatsapp',
            contactName: 'Caio Mendes',
            contactDetail: 'Nos seus contatos',
            messages: [
              {
                from: 'them',
                text: [
                  'Me manda a lista da turma ',
                  s('com o CPF dos pais', 1),
                  '? É para adiantar o cadastro.',
                ],
                time: '17:20',
              },
            ],
          },
          options: [
            'Mando a lista completa, ele é colega',
            'Mando só as colunas que o cadastro usa',
            'Mando, mas peço para ele apagar depois',
          ],
          answer: 1,
          clues: [
            danger(1, 'O cadastro não usa CPF. Mandar a mais é expor sem motivo, mesmo para um colega.'),
            safe(2, 'Colega também recebe só o que a tarefa precisa.'),
          ],
          hint: {
            ask: 'Ele é da empresa. Qual é o problema?',
            reply: [
              'Ser da empresa não muda o que a tarefa precisa. Dado a mais, em mais lugares, é mais risco.',
            ],
          },
        },
        {
          id: 'revoke-access',
          kind: 'choice',
          prompt:
            'A coordenadora saiu da escola. Ela tinha acesso a uma pasta com dados dos alunos. O que fazer?',
          options: ['Nada, ela já não trabalha lá', 'Tirar o acesso dela à pasta', 'Trocar o nome da pasta'],
          answer: 1,
          clues: [
            safe(1, 'Quem não precisa mais, não acessa mais. Tire o acesso assim que souber.'),
            danger(2, 'Trocar o nome não muda quem abre a pasta.'),
          ],
          hint: {
            ask: 'Ela não vai abrir mais, vai?',
            reply: [
              'Talvez não. Mas acesso que sobra é porta aberta, e a conta dela pode ser usada por outra pessoa.',
            ],
          },
        },
      ],
    },
  ]
}
