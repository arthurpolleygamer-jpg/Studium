import os,sys; H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import expected as X
X.D=H; q,w=X.q,X.w
w('concurso.pdf',headings=['Prova de Seleção','LÍNGUA PORTUGUESA','MATEMÁTICA','GABARITO OFICIAL'],tables=[[['Dia','Atendimentos'],['Segunda','42'],['Terça','38'],['Quarta','40']]],questions=[
 q(1,'Assinale a alternativa em que o conectivo destacado expressa ideia de oposição: "Estudou muito, MAS não passou."',['adição','causa','adversidade','conclusão'],'C','coesao-e-conectivos'),
 q(2,'Na frase "Ele chegou tarde porque perdeu o ônibus", a oração iniciada por "porque" indica',['tempo.','causa.','condição.','finalidade.'],'B','coesao-e-conectivos'),
 q(3,'O quadro mostra o número de atendimentos de um posto de saúde.\nDia | Atendimentos\nSegunda | 42\nTerça | 38\nQuarta | 40\nA média diária de atendimentos foi igual a',['38.','39.','40.','42.'],'C','media-mediana-e-moda',alsoOk=['graficos-e-tabelas']),
 q(4,'Uma torneira enche um tanque em 6 horas, e outra enche o mesmo tanque em 3 horas. Abertas juntas, em quantas horas elas enchem o tanque?',['1 hora','2 horas','4,5 horas','9 horas'],'B',None)])
w('resumo.pdf',headings=['Imunidade e vacinas','Defesa do corpo','Verifique o que aprendeu'],paragraphs=['O sistema imunológico reconhece agentes estranhos e produz anticorpos contra eles.','Atenção: vacina previne, soro trata.'],questions=[
 q(1,'A vacina contém o antígeno enfraquecido ou inativado.',['Certo','Errado'],'C','vacinas-e-imunidade',kind='judgment'),
 q(2,'O que são células de memória?',topic='vacinas-e-imunidade'), q(3,'Relacione a queda da vacinação ao retorno de doenças como o sarampo.',topic='vacinas-e-imunidade',alsoOk=['doencas-e-prevencao'])],sections=[dict(title='Defesa do corpo',topic='vacinas-e-imunidade')])
