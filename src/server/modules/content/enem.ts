import type { GoalSeed } from './types';

/**
 * ATENÇÃO: as questões abaixo são AUTORAIS e foram escritas para validar o produto.
 * Não são questões oficiais do INEP. Antes de uso com alunos reais, devem passar por
 * revisão pedagógica (enunciado, gabarito, explicação e nível de dificuldade).
 */
const SRC = 'Autoral STUDIUM (rascunho, requer revisão pedagógica)';

export const goals: GoalSeed[] = [
  {
    slug: 'enem',
    name: 'ENEM',
    description: 'Exame Nacional do Ensino Médio: Matemática, Linguagens, Natureza e Humanas.',
    available: true,
    subjects: [
      {
        slug: 'matematica',
        name: 'Matemática',
        topics: [
          {
            slug: 'razao-proporcao',
            name: 'Razão e proporção',
            description: 'Comparar grandezas, ler escalas e resolver regra de três.',
            lessons: [
              {
                slug: 'razao-escala',
                title: 'Razão e escala',
                summary: 'Calcule razões entre quantidades e converta distâncias em mapas.',
                questions: [
                  {
                    key: 'mat.razao.escala.q1',
                    prompt:
                      'Em uma sala há 12 meninas e 18 meninos. Qual é a razão entre o número de meninas e o número total de alunos?',
                    options: ['2/3', '2/5', '3/5', '1/2'],
                    correct: 1,
                    explanation:
                      'O total é 12 + 18 = 30 alunos, então a razão é 12/30 = 2/5. A fração 2/3 compara meninas com meninos (12/18), não com o total.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.razao.escala.q2',
                    prompt:
                      'Um mapa está na escala 1:50.000. Dois pontos distam 4 cm no mapa. Qual é a distância real entre eles?',
                    options: ['2 km', '20 km', '200 m', '200 km'],
                    correct: 0,
                    explanation:
                      'Cada 1 cm no mapa vale 50.000 cm na realidade. Então 4 cm valem 200.000 cm, que é 2.000 m = 2 km.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.razao.escala.q3',
                    prompt: 'Um carro percorre 270 km gastando 18 litros de combustível. Quantos quilômetros ele faz por litro?',
                    options: ['15', '18', '20', '12'],
                    correct: 0,
                    explanation: 'A razão é 270 ÷ 18 = 15 km por litro.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.razao.escala.q4',
                    prompt:
                      'Em um concurso, a razão entre aprovados e reprovados é 3 para 7. Se 60 candidatos foram aprovados, quantos foram reprovados?',
                    options: ['120', '140', '180', '200'],
                    correct: 1,
                    explanation:
                      'Cada "parte" vale 60 ÷ 3 = 20 candidatos. Os reprovados são 7 partes: 7 × 20 = 140. (200 é o total de candidatos.)',
                    difficulty: 'medio',
                    source: SRC,
                  },
                ],
              },
              {
                slug: 'regra-de-tres',
                title: 'Regra de três',
                summary: 'Resolva problemas de grandezas diretamente e inversamente proporcionais.',
                questions: [
                  {
                    key: 'mat.razao.regra3.q1',
                    prompt: 'Cinco cadernos iguais custam R$ 40,00. Quanto custam 8 desses cadernos?',
                    options: ['R$ 56,00', 'R$ 60,00', 'R$ 64,00', 'R$ 72,00'],
                    correct: 2,
                    explanation: 'Cada caderno custa 40 ÷ 5 = R$ 8,00. Então 8 cadernos custam 8 × 8 = R$ 64,00.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.razao.regra3.q2',
                    prompt:
                      'Quatro pedreiros constroem um muro em 6 dias. Mantido o mesmo ritmo, em quantos dias 8 pedreiros constroem o mesmo muro?',
                    options: ['2 dias', '4 dias', '12 dias', '3 dias'],
                    correct: 3,
                    explanation:
                      'Mais pedreiros, menos dias: as grandezas são inversamente proporcionais. Dobrando os pedreiros, o tempo cai pela metade: 6 ÷ 2 = 3 dias.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.razao.regra3.q3',
                    prompt: 'Uma impressora imprime 120 páginas em 8 minutos. Em quantos minutos ela imprime 300 páginas?',
                    options: ['16 minutos', '18 minutos', '24 minutos', '20 minutos'],
                    correct: 3,
                    explanation:
                      'Grandezas diretamente proporcionais: 120 páginas está para 8 min assim como 300 está para x. x = 300 × 8 ÷ 120 = 20 minutos.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.razao.regra3.q4',
                    prompt:
                      'Uma viagem de 360 km leva 4 horas a 90 km/h. Se a velocidade fosse de 120 km/h, quanto tempo levaria o mesmo percurso?',
                    options: ['2 h 30 min', '3 h 30 min', '3 horas', '5 horas'],
                    correct: 2,
                    explanation:
                      'Velocidade e tempo são inversamente proporcionais para a mesma distância: 360 ÷ 120 = 3 horas.',
                    difficulty: 'dificil',
                    source: SRC,
                  },
                ],
              },
            ],
          },
          {
            slug: 'porcentagem',
            name: 'Porcentagem',
            description: 'Calcular partes de um todo, aumentos e descontos.',
            prerequisite: 'razao-proporcao',
            lessons: [
              {
                slug: 'calculando-porcentagens',
                title: 'Calculando porcentagens',
                summary: 'Encontre a parte, o todo e a taxa percentual.',
                questions: [
                  {
                    key: 'mat.porcentagem.calculo.q1',
                    prompt: 'Quanto é 15% de 240?',
                    options: ['24', '32', '40', '36'],
                    correct: 3,
                    explanation: '15% de 240 = 0,15 × 240 = 36. Outra forma: 10% é 24 e 5% é 12; 24 + 12 = 36.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.porcentagem.calculo.q2',
                    prompt: 'Em uma turma de 40 alunos, 14 foram aprovados. Qual a porcentagem de aprovação?',
                    options: ['28%', '30%', '35%', '40%'],
                    correct: 2,
                    explanation: '14 ÷ 40 = 0,35, ou seja, 35%.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.porcentagem.calculo.q3',
                    prompt: '20% de uma quantia correspondem a R$ 90,00. Qual é a quantia total?',
                    options: ['R$ 360,00', 'R$ 450,00', 'R$ 400,00', 'R$ 540,00'],
                    correct: 1,
                    explanation: 'Se 20% valem 90, então 1% vale 4,50 e 100% valem R$ 450,00 (ou 90 ÷ 0,20).',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.porcentagem.calculo.q4',
                    prompt: 'Em uma pesquisa com 500 pessoas, 62% preferem a opção A. Quantas pessoas preferem a opção A?',
                    options: ['310', '312', '300', '320'],
                    correct: 0,
                    explanation: '62% de 500 = 0,62 × 500 = 310 pessoas.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                ],
              },
              {
                slug: 'aumentos-descontos',
                title: 'Aumentos e descontos',
                summary: 'Aplique aumentos e descontos e entenda variações percentuais sucessivas.',
                questions: [
                  {
                    key: 'mat.porcentagem.variacao.q1',
                    prompt: 'Um produto custa R$ 200,00 e recebe desconto de 15%. Qual o preço final?',
                    options: ['R$ 160,00', 'R$ 170,00', 'R$ 165,00', 'R$ 185,00'],
                    correct: 1,
                    explanation: 'O desconto é 0,15 × 200 = R$ 30,00. Preço final: 200 − 30 = R$ 170,00 (ou 200 × 0,85).',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.porcentagem.variacao.q2',
                    prompt:
                      'O preço de um produto sobe 10% e, em seguida, cai 10%. Em relação ao preço original, o preço final:',
                    options: [
                      'é igual ao original',
                      'aumentou 1%',
                      'diminuiu 10%',
                      'diminuiu 1%',
                    ],
                    correct: 3,
                    explanation:
                      'Os percentuais incidem sobre bases diferentes: 1,10 × 0,90 = 0,99. O preço final é 99% do original, ou seja, caiu 1%.',
                    difficulty: 'dificil',
                    source: SRC,
                  },
                  {
                    key: 'mat.porcentagem.variacao.q3',
                    prompt: 'Um salário de R$ 2.000,00 recebe aumento de 8%. Qual o novo salário?',
                    options: ['R$ 2.160,00', 'R$ 2.180,00', 'R$ 2.080,00', 'R$ 2.800,00'],
                    correct: 0,
                    explanation: 'O aumento é 0,08 × 2.000 = R$ 160,00. Novo salário: 2.000 + 160 = R$ 2.160,00 (ou 2.000 × 1,08).',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.porcentagem.variacao.q4',
                    prompt: 'O preço de um produto passou de R$ 80,00 para R$ 100,00. Qual foi o aumento percentual?',
                    options: ['20%', '25%', '22,5%', '30%'],
                    correct: 1,
                    explanation:
                      'O aumento foi de 20 reais sobre a base de 80: 20 ÷ 80 = 0,25 = 25%. (20% seria o cálculo sobre o preço final, 20 ÷ 100.)',
                    difficulty: 'medio',
                    source: SRC,
                  },
                ],
              },
            ],
          },
          {
            slug: 'funcoes-1-grau',
            name: 'Funções do 1º grau',
            description: 'Entender a reta y = ax + b, seu gráfico e aplicações.',
            prerequisite: 'porcentagem',
            lessons: [
              {
                slug: 'coeficientes-grafico',
                title: 'Coeficientes e gráfico',
                summary: 'Leia os coeficientes de f(x) = ax + b e o que dizem sobre a reta.',
                questions: [
                  {
                    key: 'mat.funcao1.coef.q1',
                    prompt:
                      'Na função f(x) = 3x − 5, qual é o coeficiente angular e o que ele indica sobre o gráfico?',
                    options: [
                      '−5; a reta cruza o eixo y em −5',
                      '3; a reta é crescente',
                      '3; a reta é decrescente',
                      '−5; a reta é crescente',
                    ],
                    correct: 1,
                    explanation:
                      'O coeficiente angular é o número que multiplica x, aqui o 3. Como 3 é positivo, a reta sobe da esquerda para a direita. O −5 é o coeficiente linear, onde a reta cruza o eixo y.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.funcao1.coef.q2',
                    prompt: 'Qual é o zero (raiz) da função f(x) = −2x + 6?',
                    options: ['−3', '3', '0', '6'],
                    correct: 1,
                    explanation: 'O zero é o x que anula f(x): −2x + 6 = 0, logo −2x = −6 e x = 3.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.funcao1.coef.q3',
                    prompt: 'Uma reta passa pelos pontos (0, 4) e (2, 10). Qual é a lei da função?',
                    options: ['f(x) = 3x + 4', 'f(x) = 4x + 3', 'f(x) = 2x + 4', 'f(x) = 3x + 10'],
                    correct: 0,
                    explanation:
                      'O ponto (0, 4) dá o coeficiente linear b = 4. O coeficiente angular é (10 − 4) ÷ (2 − 0) = 3. Logo f(x) = 3x + 4.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.funcao1.coef.q4',
                    prompt: 'Dada f(x) = −x + 7, qual é o valor de f(10)?',
                    options: ['−3', '3', '17', '−17'],
                    correct: 0,
                    explanation: 'f(10) = −10 + 7 = −3. Atenção ao sinal: o coeficiente de x é −1.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                ],
              },
              {
                slug: 'problemas-afins',
                title: 'Problemas com funções afins',
                summary: 'Modele situações do cotidiano com taxa fixa e variável.',
                questions: [
                  {
                    key: 'mat.funcao1.problemas.q1',
                    prompt:
                      'Um táxi cobra bandeirada de R$ 5,00 mais R$ 2,00 por quilômetro rodado. Quanto custa uma corrida de 12 km?',
                    options: ['R$ 24,00', 'R$ 34,00', 'R$ 29,00', 'R$ 36,00'],
                    correct: 2,
                    explanation: 'A função é C(x) = 5 + 2x. Para x = 12: 5 + 24 = R$ 29,00.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'mat.funcao1.problemas.q2',
                    prompt:
                      'Um plano cobra mensalidade fixa de R$ 60,00 mais R$ 1,50 por hora extra. Quantas horas extras resultam em uma fatura de R$ 90,00?',
                    options: ['15', '18', '25', '20'],
                    correct: 3,
                    explanation: 'Parte variável: 90 − 60 = R$ 30,00. Horas extras: 30 ÷ 1,5 = 20.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.funcao1.problemas.q3',
                    prompt:
                      'Uma vela de 30 cm queima 2 cm por hora, de modo que sua altura é h(t) = 30 − 2t. Em quanto tempo ela se consome por completo?',
                    options: ['12 h', '15 h', '28 h', '60 h'],
                    correct: 1,
                    explanation: 'Ela acaba quando h(t) = 0: 30 − 2t = 0, logo t = 15 horas.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'mat.funcao1.problemas.q4',
                    prompt:
                      'A loja A cobra 20 + 5x reais e a loja B cobra 10x reais por x unidades. Para quantas unidades os dois preços são iguais?',
                    options: ['2', '5', '4', '10'],
                    correct: 2,
                    explanation:
                      'Igualando: 20 + 5x = 10x, logo 20 = 5x e x = 4. Com 4 unidades, as duas lojas cobram R$ 40,00.',
                    difficulty: 'dificil',
                    source: SRC,
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        slug: 'portugues',
        name: 'Português',
        topics: [
          {
            slug: 'interpretacao-texto',
            name: 'Interpretação de texto',
            description: 'Identificar ideia central, argumentos e informações implícitas.',
            lessons: [
              {
                slug: 'ideia-central',
                title: 'Ideia central e argumentação',
                summary: 'Encontre a tese de um texto e os conectivos que organizam o raciocínio.',
                questions: [
                  {
                    key: 'lin.interpretacao.ideia.q1',
                    prompt:
                      '"Ler todos os dias, ainda que por poucos minutos, forma um hábito que se fortalece com a repetição. O progresso não vem de maratonas ocasionais, mas da constância." Qual é a ideia central do trecho?',
                    options: [
                      'Maratonas de leitura são a melhor forma de aprender.',
                      'Ler poucos minutos por dia não traz benefício algum.',
                      'A constância, mais que esforços ocasionais, consolida o hábito de leitura.',
                      'O hábito de leitura depende apenas de talento.',
                    ],
                    correct: 2,
                    explanation:
                      'O texto contrapõe "maratonas ocasionais" à "constância" e defende a segunda. As demais alternativas contradizem o que é afirmado.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.interpretacao.ideia.q2',
                    prompt:
                      '"O sistema de bicicletas compartilhadas reduziu o trânsito no centro, mas concentrou as estações em bairros ricos, deixando a periferia sem acesso." O texto apresenta:',
                    options: [
                      'apenas as vantagens do sistema.',
                      'um benefício do sistema e uma limitação na sua distribuição.',
                      'uma rejeição total ao uso de bicicletas.',
                      'um aumento do trânsito no centro.',
                    ],
                    correct: 1,
                    explanation:
                      'O conectivo "mas" separa o benefício (menos trânsito) da limitação (estações concentradas em bairros ricos).',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'lin.interpretacao.ideia.q3',
                    prompt:
                      '"Defender que a tecnologia, por si só, resolve a desigualdade é ignorar que o acesso a ela é desigual." Qual é a tese do autor?',
                    options: [
                      'O acesso desigual à tecnologia impede que ela, sozinha, resolva a desigualdade.',
                      'A desigualdade não existe.',
                      'Ninguém deveria usar tecnologia.',
                      'A tecnologia, sozinha, resolve a desigualdade.',
                    ],
                    correct: 0,
                    explanation:
                      'O autor critica a ideia de que a tecnologia, sozinha, resolve a desigualdade, e aponta como motivo o acesso desigual a ela. A tese é, portanto, que esse acesso desigual impede a solução apenas pela tecnologia.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'lin.interpretacao.ideia.q4',
                    prompt: 'Em "Estudou muito; portanto, foi aprovado.", que relação o conectivo "portanto" estabelece?',
                    options: ['Oposição', 'Causa', 'Condição', 'Conclusão'],
                    correct: 3,
                    explanation:
                      '"Portanto" introduz uma conclusão a partir do que foi dito antes (estudou muito → foi aprovado). A causa é "estudou muito"; o conectivo apresenta a consequência.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                ],
              },
              {
                slug: 'inferencia',
                title: 'Inferência e sentido',
                summary: 'Leia o que o texto sugere sem dizer: ironia, expressões e pistas de contexto.',
                questions: [
                  {
                    key: 'lin.interpretacao.inferencia.q1',
                    prompt:
                      '"Quando Marta abriu a porta, o cheiro de café já tomava o corredor, e a mesa estava posta para dois." Pode-se inferir que:',
                    options: [
                      'alguém havia se preparado para receber companhia.',
                      'Marta havia saído para comprar café.',
                      'a casa estava abandonada.',
                      'não havia ninguém na casa há dias.',
                    ],
                    correct: 0,
                    explanation:
                      'Café recém-feito e mesa posta para dois indicam que alguém se antecipou e preparou o encontro. As outras opções contrariam essas pistas.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'lin.interpretacao.inferencia.q2',
                    prompt:
                      '"O ônibus passou lotado por três pontos seguidos, e Júlia já olhava o relógio pela quarta vez." O que se pode inferir sobre Júlia?',
                    options: [
                      'Estava tranquila e sem compromissos.',
                      'Temia se atrasar.',
                      'Gostava de esperar.',
                      'Havia perdido o relógio.',
                    ],
                    correct: 1,
                    explanation:
                      'Olhar o relógio repetidamente enquanto os ônibus passam lotados sugere preocupação com o horário.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.interpretacao.inferencia.q3',
                    prompt: '"Que ótimo! Choveu justo no dia do meu piquenique." Qual é o sentido da frase?',
                    options: [
                      'Alegria genuína com a chuva.',
                      'Ironia: o falante está frustrado com a chuva.',
                      'Desejo de que chova mais.',
                      'Neutralidade em relação ao clima.',
                    ],
                    correct: 1,
                    explanation:
                      'A expressão elogiosa ("Que ótimo!") contradiz a situação desagradável (chuva no piquenique): é ironia, que expressa frustração.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.interpretacao.inferencia.q4',
                    prompt:
                      '"O jogador colocou o time nas costas e decidiu a partida." Na frase, "colocar o time nas costas" significa:',
                    options: [
                      'carregar fisicamente os companheiros.',
                      'abandonar o time durante o jogo.',
                      'sofrer uma lesão nas costas.',
                      'assumir o protagonismo e a responsabilidade pelo resultado.',
                    ],
                    correct: 3,
                    explanation:
                      'É uma expressão figurada: o jogador assumiu a responsabilidade e liderou a equipe até a vitória. Não há sentido literal.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                ],
              },
            ],
          },
          {
            slug: 'funcoes-linguagem',
            name: 'Funções da linguagem',
            description: 'Reconhecer a intenção comunicativa predominante em um texto.',
            prerequisite: 'interpretacao-texto',
            lessons: [
              {
                slug: 'emotiva-referencial-conativa',
                title: 'Emotiva, referencial e conativa',
                summary: 'Funções centradas no emissor, no assunto e no receptor.',
                questions: [
                  {
                    key: 'lin.funcoes.erc.q1',
                    prompt: '"Que saudade da minha terra! Como dói estar tão longe." Qual é a função da linguagem predominante?',
                    options: ['Referencial', 'Conativa', 'Emotiva', 'Fática'],
                    correct: 2,
                    explanation:
                      'O texto expressa sentimentos do próprio emissor, em primeira pessoa e com exclamações. Isso caracteriza a função emotiva (ou expressiva).',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.funcoes.erc.q2',
                    prompt: '"A água ferve a 100 °C ao nível do mar." Qual é a função da linguagem predominante?',
                    options: ['Referencial', 'Emotiva', 'Poética', 'Conativa'],
                    correct: 0,
                    explanation:
                      'A frase informa um fato objetivo sobre o mundo, sem marcas de emoção ou de apelo. É a função referencial.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.funcoes.erc.q3',
                    prompt: '"Venha hoje mesmo! Aproveite e garanta o seu desconto." Qual é a função da linguagem predominante?',
                    options: ['Emotiva', 'Metalinguística', 'Conativa', 'Referencial'],
                    correct: 2,
                    explanation:
                      'Os verbos no imperativo e o apelo direto ao leitor buscam influenciar seu comportamento. É a função conativa (ou apelativa).',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.funcoes.erc.q4',
                    prompt: 'O foco da função referencial está no:',
                    options: ['emissor.', 'receptor.', 'referente (o assunto de que se fala).', 'código.'],
                    correct: 2,
                    explanation:
                      'A função referencial centra-se no referente, isto é, no contexto ou assunto da mensagem. O emissor é o foco da emotiva e o receptor, da conativa.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                ],
              },
              {
                slug: 'poetica-fatica-metalinguistica',
                title: 'Poética, fática e metalinguística',
                summary: 'Funções centradas na mensagem, no canal e no código.',
                questions: [
                  {
                    key: 'lin.funcoes.pfm.q1',
                    prompt: '"Alô? Está me ouvindo? Alô?" Qual é a função da linguagem predominante?',
                    options: ['Fática', 'Referencial', 'Poética', 'Emotiva'],
                    correct: 0,
                    explanation:
                      'O falante testa se o canal de comunicação está funcionando. Esse é o objetivo da função fática.',
                    difficulty: 'facil',
                    source: SRC,
                  },
                  {
                    key: 'lin.funcoes.pfm.q2',
                    prompt:
                      '"Substantivo é a palavra que nomeia seres, objetos e sentimentos." Qual é a função da linguagem predominante?',
                    options: ['Conativa', 'Fática', 'Emotiva', 'Metalinguística'],
                    correct: 3,
                    explanation:
                      'A língua é usada para explicar a própria língua (o código). Isso define a função metalinguística.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'lin.funcoes.pfm.q3',
                    prompt:
                      '"O vento venta, o tempo tece, a tarde cede." Que função da linguagem predomina, considerando o trabalho com sons e ritmo?',
                    options: ['Referencial', 'Poética', 'Conativa', 'Emotiva'],
                    correct: 1,
                    explanation:
                      'A repetição de sons (aliteração) e o ritmo chamam atenção para a forma da própria mensagem. É a função poética.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                  {
                    key: 'lin.funcoes.pfm.q4',
                    prompt: 'Um poema que fala sobre como se faz um poema apresenta, principalmente, a função:',
                    options: ['fática.', 'conativa.', 'referencial.', 'metalinguística.'],
                    correct: 3,
                    explanation:
                      'Quando a linguagem (o poema) fala da própria linguagem (como se faz um poema), predomina a função metalinguística.',
                    difficulty: 'medio',
                    source: SRC,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'vestibulares',
    name: 'Vestibulares',
    description: 'Provas próprias das universidades.',
    available: false,
    subjects: [],
  },
  {
    slug: 'concursos',
    name: 'Concursos públicos',
    description: 'Trilhas por edital e banca.',
    available: false,
    subjects: [],
  },
];
