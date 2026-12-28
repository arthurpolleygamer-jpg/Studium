import os,sys; H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import expected as X
X.D=H; q,w=X.q,X.w
w('historia.pdf',headings=['Lista de História e Sociologia'],questions=[
 q(1,'A abolição da escravidão foi oficializada durante o',['Brasil Colônia.','Segundo Reinado.','Governo Provisório.','Estado Novo.'],'B','abolicao',alsoOk=['segundo-reinado']),
 q(2,'Segundo o texto, a Lei Áurea',['garantiu terra aos libertos.','resolveu a desigualdade racial.','não foi acompanhada de políticas de inclusão.','foi revogada no ano seguinte.'],'C','abolicao'),
 q(3,'O período conhecido como ditadura militar, no Brasil, teve início em',['1930.','1945.','1964.','1985.'],'C','ditadura-militar'),
 q(4,'Explique o que é democracia direta.',topic='democracia-e-movimentos-sociais')])
w('aula.md',headings=['Porcentagem na prática','O que é porcentagem','Pratique'],paragraphs=['Porcentagem é a razão entre um número e 100. Dizer 25% é o mesmo que dizer 25 em cada 100.','Exemplo: 10% de 350 é 35.'],tables=[[['Fração','Porcentagem'],['1/2','50%'],['1/4','25%']]],questions=[
 q(1,'Uma turma de 40 alunos teve 6 faltas. Qual foi a porcentagem de faltas?',['6%','10%','15%','40%'],'C','porcentagem'),
 q(2,'Um desconto de 20% sobre R$ 90 equivale a quanto?',['R$ 9','R$ 18','R$ 20','R$ 70'],'B','porcentagem',expl='0,2 vezes 90 é 18.')],sections=[dict(title='O que é porcentagem',topic='porcentagem')])
w('planilha.csv',questions=[
 q(1,'Qual vírus transmite a dengue?',['Zika','DENV','HIV','Influenza'],'B','doencas-e-prevencao',expl='O DENV é o vírus da dengue.'),
 q(2,'As vacinas estimulam a produção de',['glicose','anticorpos','hemoglobina','insulina'],'B','vacinas-e-imunidade'),
 q(3,'Quanto é 7 x 8?',['54','56','58','64'],None,None)])
