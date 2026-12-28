/**
 * Plano de conteúdo do ENEM: área → matéria → unidade → tópico. É a ESTRUTURA (o que ensinar e em que ordem); lições e questões vêm depois.
 *
 * Fonte: Matrizes de Referência do Enem, Inep 2026, seção "Objetos de conhecimento". `ref` diz a que grupo da matriz a unidade responde.
 * O que é NOSSO e não do Inep: a divisão de Linguagens e de Humanas em matérias (a matriz não separa), a ordem, as etapas e os nomes curtos.
 * Está prevista outra matriz para 2028: quando sair, mudam `ref`, unidades e ordem.
 * O progresso do aluno fica preso ao tópico, então reorganizar unidades não apaga nada.
 *
 * O identificador do tópico (slug) nasce do nome. Para RENOMEAR um tópico publicado, fixe o slug antigo no 3º campo.
 * Tópico sem lição publicada não aparece para o aluno.
 */
export interface PlanTopic { slug: string; name: string; description: string }
export interface PlanUnit { slug: string; name: string; ref: string; /** 1 = abrir o app; 2 = completar a base; 3 = aprofundar. */ stage: 1 | 2 | 3; topics: PlanTopic[] }
export interface PlanSubject { slug: string; name: string; area: string; units: PlanUnit[] }
export interface Curriculum { goal: string; matrix: string; areas: { slug: string; name: string }[]; subjects: PlanSubject[] }

export const slugify = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ºª]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
type T = [name: string, description: string, slug?: string];
const u = (name: string, ref: string, stage: 1 | 2 | 3, topics: T[]): PlanUnit => ({ slug: slugify(name), name, ref, stage, topics: topics.map(([n, description, slug]) => ({ slug: slug ?? slugify(n), name: n, description })) });
const ORG = 'Formas de organização social, movimentos sociais, pensamento político e ação do Estado';
const PROD = 'Características e transformações das estruturas produtivas';
const LIT = 'Estudo do texto literário';
const L2 = 'Competência de área 2: língua estrangeira moderna';
const RED = 'Matriz de Referência para a Redação do Enem';

export const enemCurriculum: Curriculum = {
  goal: 'enem',
  matrix: 'Matriz de Referência do Enem (Inep, 2026)',
  areas: [
    { slug: 'matematica', name: 'Matemática' }, { slug: 'linguagens', name: 'Linguagens' }, { slug: 'natureza', name: 'Ciências da Natureza' },
    { slug: 'humanas', name: 'Ciências Humanas' }, { slug: 'redacao', name: 'Redação' },
  ],
  subjects: [
    { slug: 'matematica', name: 'Matemática', area: 'matematica', units: [
      u('Matemática básica', 'Conhecimentos numéricos', 1, [
        ['Razão e proporção', 'Comparar grandezas, ler escalas e resolver regra de três.', 'razao-proporcao'],
        ['Porcentagem', 'Calcular partes de um total, aumentos e descontos.', 'porcentagem'],
        ['Operações e frações', 'Calcular com números inteiros, decimais, frações e potências.'],
        ['Divisores e múltiplos', 'Usar fatoração, MMC e MDC para resolver problemas.'],
        ['Unidades de medida', 'Converter comprimento, área, volume, massa e tempo.'],
        ['Juros simples e compostos', 'Entender empréstimos, parcelas e rendimentos.'],
      ]),
      u('Funções e equações', 'Conhecimentos algébricos', 1, [
        ['Funções do 1º grau', 'Ler gráficos e modelar situações de variação constante.', 'funcoes-1-grau'],
        ['Equações e sistemas', 'Traduzir problemas em equações e resolvê-las.'],
        ['Funções do 2º grau', 'Interpretar parábolas, máximos e mínimos.'],
        ['Função exponencial', 'Modelar crescimento e queda rápidos.'],
        ['Logaritmos', 'Usar logaritmos e escalas logarítmicas.'],
        ['Funções trigonométricas', 'Descrever fenômenos que se repetem.'],
      ]),
      u('Estatística e probabilidade', 'Conhecimentos de estatística e probabilidade', 1, [
        ['Gráficos e tabelas', 'Extrair e comparar informações de dados apresentados.'],
        ['Média, mediana e moda', 'Resumir dados e escolher a medida adequada.'],
        ['Dispersão de dados', 'Comparar regularidade com variância e desvio padrão.'],
        ['Contagem', 'Contar possibilidades sem listar todas.'],
        ['Probabilidade', 'Calcular a chance de um evento acontecer.'],
      ]),
      u('Geometria plana', 'Conhecimentos geométricos', 2, [
        ['Ângulos e polígonos', 'Reconhecer figuras e calcular ângulos.'],
        ['Áreas e perímetros', 'Medir figuras planas simples e compostas.'],
        ['Semelhança e Tales', 'Relacionar figuras de mesma forma e tamanhos diferentes.'],
        ['Triângulo retângulo', 'Usar Pitágoras, seno, cosseno e tangente.'],
        ['Circunferência e círculo', 'Calcular comprimento, área e ângulos no círculo.'],
      ]),
      u('Geometria espacial', 'Conhecimentos geométricos', 2, [
        ['Visão espacial e projeções', 'Imaginar sólidos, planificações, vistas e trajetos.'],
        ['Prismas e cilindros', 'Calcular área e volume de sólidos retos.'],
        ['Pirâmides, cones e esferas', 'Calcular área e volume de sólidos com ponta ou curvos.'],
      ]),
      u('Sequências e geometria analítica', 'Conhecimentos algébricos/geométricos e numéricos', 3, [
        ['Progressões', 'Reconhecer PA e PG e somar seus termos.'],
        ['Plano cartesiano e retas', 'Localizar pontos e interpretar a equação da reta.'],
        ['Equação da circunferência', 'Ligar a equação à figura no plano.'],
      ]),
    ] },
    { slug: 'portugues', name: 'Português', area: 'linguagens', units: [
      u('Leitura e interpretação', 'Estudo do texto', 1, [
        ['Interpretação de texto', 'Identificar ideia central, argumentos e informações implícitas.', 'interpretacao-texto'],
        ['Funções da linguagem', 'Reconhecer a intenção de quem fala ou escreve.', 'funcoes-linguagem'],
        ['Gêneros e tipos textuais', 'Reconhecer notícia, crônica, carta, tirinha e outros gêneros.'],
        ['Textos com imagem', 'Ler charges, infográficos, campanhas e quadrinhos.'],
      ]),
      u('Língua em uso', 'Estudo dos aspectos linguísticos da língua portuguesa', 1, [
        ['Variação linguística', 'Entender diferenças regionais, sociais e de situação.'],
        ['Coesão e conectivos', 'Ligar partes do texto e reconhecer a relação entre elas.'],
        ['Sentidos das palavras', 'Interpretar ambiguidade, ironia, sentido próprio e figurado.'],
        ['Norma-padrão', 'Usar pontuação, concordância e pronomes conforme a situação.'],
      ]),
      u('Argumentação', 'Estudo do texto argumentativo, seus gêneros e recursos linguísticos', 2, [
        ['Tese e argumentos', 'Separar opinião, fato, tese e justificativa.'],
        ['Estratégias de convencimento', 'Reconhecer recursos usados para persuadir.'],
      ]),
      u('Comunicação digital', 'Estudo dos gêneros digitais', 2, [
        ['Gêneros digitais', 'Ler postagens, memes, blogs e hipertextos.'],
        ['Tecnologia e sociedade', 'Avaliar efeitos da internet e a confiabilidade da informação.'],
      ]),
    ] },
    { slug: 'biologia', name: 'Biologia', area: 'natureza', units: [
      u('Ecologia e ambiente', 'Ecologia e ciências ambientais', 1, [
        ['Cadeias e teias alimentares', 'Acompanhar a energia e a matéria entre os seres vivos.'],
        ['Relações entre seres vivos', 'Distinguir competição, parasitismo, mutualismo e outras.'],
        ['Ciclos da natureza', 'Entender os ciclos da água, do carbono e do nitrogênio.'],
        ['Biomas', 'Comparar os biomas brasileiros e suas ameaças.'],
        ['Problemas ambientais', 'Analisar poluição, efeito estufa, desmatamento e conservação.'],
      ]),
      u('Saúde e qualidade de vida', 'Qualidade de vida das populações humanas', 1, [
        ['Doenças e prevenção', 'Relacionar causa, transmissão e prevenção.'],
        ['Vacinas e imunidade', 'Entender como o corpo se defende.'],
        ['Saneamento e saúde pública', 'Ligar condições de vida a indicadores de saúde.'],
      ]),
      u('Células e metabolismo', 'Moléculas, células e tecidos', 2, [
        ['Estrutura da célula', 'Reconhecer as partes da célula e suas funções.'],
        ['Fotossíntese e respiração', 'Comparar como os seres obtêm e usam energia.'],
        ['Divisão celular', 'Distinguir mitose de meiose.'],
        ['DNA e proteínas', 'Acompanhar o caminho do gene à proteína.'],
        ['Biotecnologia', 'Avaliar transgênicos, clonagem e terapias.'],
      ]),
      u('Genética e evolução', 'Hereditariedade e diversidade da vida; Origem e evolução da vida', 2, [
        ['Leis de Mendel', 'Prever características em cruzamentos.'],
        ['Heranças e grupos sanguíneos', 'Interpretar heredogramas, sistema ABO e herança ligada ao sexo.'],
        ['Seleção natural', 'Explicar adaptações sem ideia de intenção.'],
        ['Origem das espécies', 'Entender evidências e árvores evolutivas.'],
      ]),
      u('Seres vivos e corpo humano', 'Identidade dos seres vivos', 3, [
        ['Vírus, bactérias e fungos', 'Comparar microrganismos e seus papéis.'],
        ['Plantas', 'Entender estrutura, transporte e reprodução das plantas.'],
        ['Animais', 'Comparar grupos animais e suas adaptações.'],
        ['Sistemas do corpo humano', 'Ligar digestão, respiração, circulação e excreção.'],
        ['Hormônios e sistema nervoso', 'Entender como o corpo se regula.'],
      ]),
    ] },
    { slug: 'quimica', name: 'Química', area: 'natureza', units: [
      u('Matéria e átomo', 'Transformações químicas; Materiais, suas propriedades e usos', 1, [
        ['Misturas e separação', 'Escolher o método certo para separar materiais.'],
        ['Modelos atômicos', 'Acompanhar como a ideia de átomo mudou.'],
        ['Tabela periódica', 'Usar a posição do elemento para prever propriedades.'],
        ['Ligações químicas', 'Relacionar o tipo de ligação às propriedades.'],
      ]),
      u('Reações e cálculos', 'Representação das transformações químicas', 1, [
        ['Balanceamento', 'Representar reações conservando os átomos.'],
        ['Mol e massa molar', 'Converter entre massa, quantidade e partículas.'],
        ['Estequiometria', 'Calcular quantidades de reagentes e produtos.'],
      ]),
      u('Água e soluções', 'Água', 2, [
        ['Concentração de soluções', 'Calcular e comparar concentrações e diluições.'],
        ['Solubilidade', 'Interpretar curvas e solubilidade de gases.'],
        ['Ácidos, bases, sais e óxidos', 'Reconhecer funções inorgânicas no cotidiano.'],
        ['Propriedades coligativas', 'Entender efeitos de um soluto na água.'],
      ]),
      u('Energia nas reações', 'Transformações químicas e energia; Energias químicas no cotidiano', 2, [
        ['Termoquímica', 'Calcular calor absorvido ou liberado.'],
        ['Pilhas e eletrólise', 'Acompanhar elétrons em pilhas e na metalurgia.'],
        ['Combustíveis', 'Comparar combustíveis fósseis e renováveis.'],
        ['Radioatividade', 'Entender decaimento, meia-vida e usos nucleares.'],
      ]),
      u('Química orgânica', 'Compostos de carbono', 2, [
        ['Cadeias e hidrocarbonetos', 'Ler e classificar cadeias de carbono.'],
        ['Funções orgânicas', 'Identificar grupos em remédios, alimentos e materiais.'],
        ['Polímeros, sabões e biomoléculas', 'Relacionar estrutura e uso de grandes moléculas.'],
      ]),
      u('Velocidade e equilíbrio', 'Dinâmica das transformações químicas; Transformação química e equilíbrio', 3, [
        ['Velocidade das reações', 'Prever o efeito de temperatura, superfície e catalisador.'],
        ['Equilíbrio químico', 'Prever deslocamentos do equilíbrio.'],
        ['pH e hidrólise', 'Interpretar a acidez de soluções.'],
      ]),
      u('Química e meio ambiente', 'Relações da Química com as tecnologias, a sociedade e o meio ambiente', 3, [
        ['Poluição do ar e da água', 'Explicar chuva ácida, ozônio e contaminação.'],
        ['Tratamento de água', 'Acompanhar as etapas até a água potável.'],
      ]),
    ] },
    { slug: 'fisica', name: 'Física', area: 'natureza', units: [
      u('Movimento e forças', 'Conhecimentos básicos e fundamentais; O movimento, o equilíbrio e a descoberta de leis físicas', 1, [
        ['Grandezas e notação científica', 'Lidar com unidades, ordens de grandeza e vetores.'],
        ['Velocidade e aceleração', 'Descrever movimentos com números e gráficos.'],
        ['Leis de Newton', 'Explicar por que os corpos mudam de movimento.'],
        ['Atrito e equilíbrio', 'Analisar forças em situações reais, alavancas e torque.'],
        ['Impulso e colisões', 'Usar a conservação da quantidade de movimento.'],
        ['Pressão e empuxo', 'Explicar por que objetos flutuam ou afundam.'],
      ]),
      u('Energia', 'Energia, trabalho e potência', 1, [
        ['Trabalho e potência', 'Relacionar força, deslocamento, energia e tempo.'],
        ['Conservação da energia', 'Acompanhar transformações de energia.'],
        ['Fontes de energia', 'Comparar usinas, eficiência e impactos.'],
      ]),
      u('Eletricidade e magnetismo', 'Fenômenos elétricos e magnéticos', 2, [
        ['Corrente, tensão e resistência', 'Usar a lei de Ohm em situações simples.'],
        ['Circuitos elétricos', 'Analisar ligações em série e em paralelo.'],
        ['Consumo de energia', 'Calcular potência e gasto de aparelhos.'],
        ['Cargas e campo elétrico', 'Explicar eletrização e atração entre cargas.'],
        ['Magnetismo e indução', 'Entender ímãs, motores e geradores.'],
      ]),
      u('Ondas e luz', 'Oscilações, ondas, óptica e radiação', 2, [
        ['Características das ondas', 'Relacionar frequência, comprimento e velocidade.'],
        ['Som', 'Explicar altura, intensidade, eco e ressonância.'],
        ['Reflexão, refração e lentes', 'Prever imagens em espelhos, lentes e no olho.'],
        ['Radiações', 'Comparar ondas de rádio, micro-ondas, luz e raios X.'],
      ]),
      u('Calor', 'O calor e os fenômenos térmicos', 2, [
        ['Temperatura e calor', 'Distinguir os conceitos e as formas de transmissão.'],
        ['Calorimetria e mudanças de estado', 'Calcular trocas de calor.'],
        ['Dilatação e gases', 'Prever efeitos do aquecimento em materiais e gases.'],
        ['Máquinas térmicas', 'Entender motores, geladeiras e rendimento.'],
      ]),
      u('Gravitação e Universo', 'A Mecânica e o funcionamento do Universo', 3, [
        ['Gravitação e leis de Kepler', 'Explicar órbitas, peso e satélites.'],
        ['Terra, Lua e Universo', 'Explicar fases da Lua, eclipses, marés e origem do Universo.'],
      ]),
    ] },
    { slug: 'historia', name: 'História', area: 'humanas', units: [
      u('Brasil Colônia', `Diversidade cultural, conflitos e vida em sociedade; ${PROD}`, 1, [
        ['Povos indígenas', 'Reconhecer a diversidade antes e depois da conquista.'],
        ['Economia colonial', 'Relacionar açúcar, ouro, terra e poder.'],
        ['Escravidão e resistência', 'Analisar o tráfico, o trabalho e as formas de resistência.'],
        ['Revoltas coloniais', 'Comparar causas e projetos dos movimentos.'],
      ]),
      u('Brasil Império', ORG, 1, [
        ['Independência do Brasil', 'Entender quem conduziu e quem ficou de fora.'],
        ['Primeiro Reinado e Regências', 'Analisar conflitos na formação do Estado.'],
        ['Segundo Reinado', 'Relacionar café, imigração e política.'],
        ['Abolição', 'Entender o processo, a luta e o que faltou depois.'],
      ]),
      u('Brasil República', ORG, 1, [
        ['Primeira República', 'Analisar o poder local, as revoltas e a exclusão.'],
        ['Era Vargas', 'Comparar direitos trabalhistas, propaganda e autoritarismo.'],
        ['Brasil de 1946 a 1964', 'Entender democracia, desenvolvimento e crise.'],
        ['Ditadura militar', 'Analisar repressão, economia e resistência.'],
        ['Redemocratização e Constituição de 1988', 'Relacionar a abertura política aos direitos atuais.'],
      ]),
      u('Mundo antigo e medieval', ORG, 3, [
        ['Grécia e Roma', 'Comparar cidadania, política e escravidão antigas.'],
        ['Idade Média', 'Entender feudalismo, Igreja e mundo islâmico.'],
        ['África antes da colonização', 'Conhecer reinos, comércio e culturas africanas.'],
      ]),
      u('Mundo moderno', `${ORG}; ${PROD}`, 2, [
        ['Renascimento e Reforma', 'Relacionar mudanças culturais e religiosas.'],
        ['Expansão marítima e conquista da América', 'Analisar motivos e consequências do contato.'],
        ['Absolutismo e Iluminismo', 'Comparar o poder do rei e suas críticas.'],
        ['Revolução Industrial', 'Entender mudanças no trabalho e na vida urbana.'],
        ['Revolução Francesa', 'Relacionar direitos, cidadania e ruptura política.'],
      ]),
      u('Mundo contemporâneo', ORG, 2, [
        ['Imperialismo', 'Analisar a dominação da África e da Ásia.'],
        ['Guerras mundiais', 'Relacionar causas, efeitos e novos equilíbrios.'],
        ['Revolução Russa', 'Entender causas, projetos e desdobramentos.'],
        ['Fascismo e nazismo', 'Reconhecer características dos regimes totalitários.'],
        ['Guerra Fria e descolonização', 'Ligar a disputa entre potências às independências.'],
      ]),
    ] },
    { slug: 'geografia', name: 'Geografia', area: 'humanas', units: [
      u('Mapas e localização', 'Representação espacial', 1, [
        ['Coordenadas e fusos', 'Localizar pontos e calcular horários.'],
        ['Escala e leitura de mapas', 'Medir distâncias e interpretar legendas.'],
        ['Projeções cartográficas', 'Reconhecer distorções e escolhas de cada mapa.'],
      ]),
      u('Natureza e ambiente', 'Os domínios naturais e a relação do ser humano com o ambiente', 1, [
        ['Clima', 'Explicar fatores climáticos e fenômenos como o El Niño.'],
        ['Relevo e solos', 'Relacionar formação, erosão e uso.'],
        ['Água e bacias hidrográficas', 'Analisar uso, disputa e escassez de água.'],
        ['Domínios brasileiros', 'Relacionar clima, relevo e vegetação do Brasil.'],
        ['Questões ambientais globais', 'Avaliar acordos, aquecimento global e sustentabilidade.'],
      ]),
      u('População e cidades', `${ORG}; ${PROD}`, 2, [
        ['Dinâmica da população', 'Ler pirâmides etárias e taxas.'],
        ['Migrações', 'Explicar causas e efeitos dos deslocamentos.'],
        ['Urbanização', 'Analisar crescimento, segregação e mobilidade.'],
      ]),
      u('Economia e espaço', PROD, 2, [
        ['Indústria', 'Comparar modelos de produção e localização.'],
        ['Agropecuária e questão agrária', 'Relacionar agronegócio, terra e trabalho.'],
        ['Globalização', 'Analisar redes, comércio e desigualdade.'],
        ['Transportes e energia no Brasil', 'Relacionar infraestrutura e integração do território.'],
      ]),
      u('Geopolítica', ORG, 3, [
        ['Estado, território e fronteiras', 'Distinguir conceitos e analisar disputas.'],
        ['Blocos e organismos internacionais', 'Comparar objetivos e níveis de integração.'],
        ['Conflitos contemporâneos', 'Relacionar causas políticas, econômicas e étnicas.'],
      ]),
    ] },
    { slug: 'filosofia', name: 'Filosofia', area: 'humanas', units: [
      u('Filosofia antiga', ORG, 2, [
        ['Do mito à razão', 'Entender o nascimento da filosofia.'],
        ['Sócrates, Platão e Aristóteles', 'Comparar conhecimento, ética e política.'],
      ]),
      u('Conhecimento e ciência', ORG, 3, [
        ['Fé e razão na Idade Média', 'Comparar Agostinho e Tomás de Aquino.'],
        ['Racionalismo e empirismo', 'Comparar as origens do conhecimento.'],
        ['Kant e os limites da razão', 'Entender conhecimento e dever moral.'],
      ]),
      u('Ética e política', ORG, 2, [
        ['Maquiavel e o poder', 'Analisar a política como ela funciona.'],
        ['Contratualistas', 'Comparar Hobbes, Locke e Rousseau.'],
        ['Filosofia contemporânea', 'Discutir liberdade, técnica e poder.'],
      ]),
    ] },
    { slug: 'sociologia', name: 'Sociologia', area: 'humanas', units: [
      u('Pensar a sociedade', ORG, 2, [
        ['Durkheim, Weber e Marx', 'Comparar três formas de explicar a sociedade.'],
        ['Trabalho e desigualdade', 'Relacionar classe, renda e novas formas de trabalho.'],
      ]),
      u('Cultura e identidade', 'Diversidade cultural, conflitos e vida em sociedade', 2, [
        ['Cultura e diversidade', 'Reconhecer etnocentrismo e valorizar o patrimônio.'],
        ['Indústria cultural', 'Analisar mídia, consumo e opinião.'],
        ['Racismo e questões de gênero', 'Analisar desigualdades e formas de enfrentá-las.'],
      ]),
      u('Cidadania', ORG, 1, [
        ['Direitos e cidadania', 'Distinguir direitos civis, políticos e sociais.'],
        ['Democracia e movimentos sociais', 'Relacionar participação e conquista de direitos.'],
      ]),
    ] },
    { slug: 'literatura', name: 'Literatura', area: 'linguagens', units: [
      u('Leitura literária', LIT, 1, [
        ['Gêneros literários', 'Reconhecer o épico, o lírico e o dramático.'],
        ['Figuras de linguagem', 'Interpretar metáfora, ironia, antítese e outras.'],
      ]),
      u('Do Barroco ao Realismo', LIT, 2, [
        ['Barroco e Arcadismo', 'Relacionar os textos ao Brasil colonial.'],
        ['Romantismo', 'Reconhecer nação, amor e crítica social.'],
        ['Realismo e Naturalismo', 'Analisar a crítica à sociedade do século XIX.'],
        ['Parnasianismo e Simbolismo', 'Comparar forma, som e sugestão.'],
      ]),
      u('Do Modernismo a hoje', LIT, 2, [
        ['Modernismo', 'Entender a ruptura e a busca por uma língua brasileira.'],
        ['Romance de 1930', 'Relacionar literatura, seca e desigualdade.'],
        ['Literatura contemporânea', 'Ler prosa e poesia recentes.'],
        ['Vozes negras e indígenas', 'Reconhecer autorias e tradições por muito tempo apagadas.'],
      ]),
    ] },
    { slug: 'artes', name: 'Artes', area: 'linguagens', units: [
      u('Linguagens da arte', 'Produção e recepção de textos artísticos', 3, [
        ['Artes visuais', 'Interpretar pintura, escultura, fotografia e grafite.'],
        ['Música, dança e teatro', 'Relacionar a obra ao seu contexto.'],
        ['Vanguardas e arte moderna', 'Reconhecer propostas e rupturas.'],
        ['Arte popular e patrimônio', 'Valorizar saberes, festas e bens culturais.'],
      ]),
    ] },
    { slug: 'educacao-fisica', name: 'Educação Física', area: 'linguagens', units: [
      u('Corpo e cultura', 'Estudo das práticas corporais', 3, [
        ['Corpo, saúde e padrões', 'Discutir exercício, imagem corporal e mídia.'],
        ['Esportes, lutas, danças e jogos', 'Relacionar práticas, regras e culturas.'],
      ]),
    ] },
    { slug: 'ingles', name: 'Inglês', area: 'linguagens', units: [
      u('Leitura em inglês', L2, 2, [
        ['Estratégias de leitura em inglês', 'Usar título, imagem, cognatos e contexto.'],
        ['Vocabulário em contexto', 'Deduzir palavras e evitar falsos cognatos.'],
        ['Notícias, tirinhas e canções em inglês', 'Reconhecer objetivo e crítica do texto.'],
      ]),
    ] },
    { slug: 'espanhol', name: 'Espanhol', area: 'linguagens', units: [
      u('Leitura em espanhol', L2, 2, [
        ['Estratégias de leitura em espanhol', 'Usar semelhanças com o português sem se enganar.'],
        ['Falsos cognatos em espanhol', 'Evitar as armadilhas mais comuns.'],
        ['Notícias, tirinhas e canções em espanhol', 'Reconhecer objetivo, crítica e cultura.'],
      ]),
    ] },
    { slug: 'redacao', name: 'Redação', area: 'redacao', units: [
      u('Estrutura do texto', RED, 1, [
        ['Entender a proposta', 'Ler o tema e os textos de apoio sem fugir do assunto.'],
        ['Tese e introdução', 'Apresentar o tema e a posição defendida.'],
        ['Desenvolvimento', 'Organizar argumentos com repertório pertinente.'],
        ['Proposta de intervenção', 'Montar uma proposta completa e respeitosa dos direitos humanos.'],
      ]),
      u('Escrita e critérios', RED, 2, [
        ['As cinco competências', 'Entender como a redação é avaliada.'],
        ['Coesão na redação', 'Ligar frases e parágrafos com variedade.'],
        ['Erros comuns', 'Reconhecer e corrigir deslizes frequentes.'],
      ]),
    ] },
  ],
};
