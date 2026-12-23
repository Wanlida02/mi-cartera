# Mi Cartera · Método de valoración (módulo Valoración)

Versión del motor: v93 (`js/val.js`), 23 de diciembre de 2026. Fórmulas tal como están en el código.
Importes en millones; precios y valores por acción en la divisa de la ficha.

---

## 0. Resumen en una línea

Se proyecta la empresa **5 años** con unos supuestos (crecimiento, margen, impuestos, recompras), se le pone en el año 5 el **múltiplo que el mercado suele pagar por ella** y se calcula la **rentabilidad anual** que daría comprar hoy. No es un DCF: es un modelo de **múltiplo de salida + TIR** (método «M14»), con un DCF inverso solo como contraste.

---

## 1. Datos de partida (último ejercicio de la ficha, «año base»)

Para el último año $i$ de la ficha:

$$\text{EBIT}_R = \text{EBIT} - \text{Extraordinarios}$$

$$\text{Impuestos}_R = \text{Impuestos}\times\frac{\text{EBIT}-\text{Intereses}-\text{Extraordinarios}}{\text{EBIT}-\text{Intereses}}$$

$$\text{BN} = \text{EBIT}_R - \text{Intereses} - \text{Impuestos}_R - \text{Minoritarios} + \text{Otros}$$

$$\text{EBITDA} = \text{EBIT}_R + \text{D\&A}$$

$$\text{FCF} = \text{EBITDA} - \text{Capex} - \text{Intereses} - \text{Impuestos}_R - \text{Minoritarios} - \text{Arrendamientos pagados}$$

$$\text{Deuda neta (DN)} = \text{Deuda financiera} + \text{Deuda por arrendamientos} - \text{Caja}$$

$$\text{Capitalización} = \text{Precio}\times\text{Acciones diluidas}\qquad \text{EV} = \text{Capitalización} + \text{DN}$$

Notas:
- **Intereses**: gasto financiero bruto (positivo = coste).
- **Caja**: efectivo + inversiones a corto plazo.
- **Otros**: resultado de participadas y pensiones; se mantiene constante.
- **Capex**: es el capex total. El FCF no descuenta la variación del circulante.

---

## 2. Supuestos por defecto (escenario Conservador)

Cada supuesto se puede cambiar a mano en la tabla «Escenarios y supuestos». Solo queda fija la celda que tocas, y si la vacías vuelve al valor automático.

| Supuesto | Fórmula |
|---|---|
| **Crecimiento de ventas** $g$ (v93) | $\frac{1}{2}\,g_{\text{hist}} + \frac{1}{2}\cdot 4\,\%$, con $g_{\text{hist}} = \min(\text{CAGR}_{5}(\text{Ventas}),\ \text{CAGR desde el año previo a una caída} > 10\,\%)$, acotado a $[0\,\%, 25\,\%]$; si no hay datos, 3 % |
| **Margen EBIT** $m$ | $\min(\text{media de los 3 últimos márgenes},\ \text{último margen})$, usando solo **años normales** |
| **Tipo impositivo** $t$ | media de los 3 últimos tipos efectivos entre 5 % y 40 %, acotada a $[12\,\%, 30\,\%]$; si no hay datos, 22 % |
| **Variación de acciones** $a$ | $\text{CAGR}_{3}(\text{Acciones})$; si el último año ya recompró, $\min(a, 0)$; acotada a $[-4\,\%, +2\,\%]$ |
| **Múltiplos de salida** | los «Múltiplos históricos» de la ficha (sección 6) o, si no hay, genéricos: PER 15, P/FCF 15, EV/EBITDA 9, EV/EBIT 11 |

**Crecimiento comprado con acciones (v85, Damodaran, solo aviso).** Si las acciones, sin contar splits, crecieron más del 5 % al año en 5 años y el crecimiento por acción queda 5 puntos o más por debajo de $g$, se avisa:

$$g_{\text{por acción}} = \frac{1+g}{1+a_5}\,(1+a) - 1$$

No se aplica solo: en el backtest de la v93 mejora en una muestra y empeora en otra, así que no hay prueba suficiente.

**Por qué el crecimiento se parte a medio camino del 4 % (v93; Mauboussin, Chan-Karceski-Lakonishok).** El crecimiento pasado apenas se repite. Esto es lo que crecieron de verdad las ventas en los 5 años siguientes (396 empresas de EE. UU., 2013-2025):

| Crecimiento histórico | Crecimiento real después (mediana) |
|---|---|
| Sin crecer | 4,7 % |
| 0-4 % | 3,8-4,2 % |
| 4-8 % | 5,1 % |
| 8-12 % | 6,6 % |
| 12-20 % | 7,1 % |
| Más del 20 % | 7,5 % |

Con el histórico tal cual, el error mediano de las ventas a 5 años era del 21-23 %; a medio camino del 4 %, del 18-19 %. Si conoces una razón concreta para que siga creciendo (cartera de pedidos, producto nuevo), escribe tu crecimiento: lo escrito a mano manda.

Un **año de crisis** es aquel con ventas más de un 10 % por debajo del año anterior, o con un margen inferior a la mitad de la mediana del resto de años.

Si la empresa está marcada como **cíclica**:
- $g_{\text{hist}}$ = CAGR de toda la serie (y también se parte a medio camino del 4 %);
- $m$ = **mediana** de los márgenes de toda la serie.

### Escenarios

| | Crecimiento | Margen | Múltiplos |
|---|---|---|---|
| **Pesimista** | $g \times 0{,}5$ | $m \times 0{,}8$ | $\times\,0{,}7$ |
| **Conservador** | $g$ | $m$ | $\times\,1$ |
| **Optimista** | $g \times 1{,}5$ | $m \times 1{,}15$ | $\times\,1{,}25$ |

---

## 3. Proyección a 5 años ($k = 1\dots5$)

**Crecimiento que se desvanece.** Si $g > 4\,\%$, el exceso sobre el 4 % se reduce linealmente hasta la mitad en el año 5. Se puede desactivar por escenario con `fade: false`.

$$g_k = 4\,\% + (g - 4\,\%)\,\big(1 - 0{,}125\,(k-1)\big)$$

Cuentas de cada año:

$$\text{Ventas}_k = \text{Ventas}_{k-1}\,(1+g_k)$$

$$\text{D\&A}_k = \text{D\&A}_{k-1}\,(1+g_k)\qquad \text{Intereses}_k = \text{Intereses}_{k-1}\,(1+g_k)\qquad \text{Min}_k = \text{Min}_{k-1}\,(1+g_k)$$

$$\text{EBIT}_k = \text{Ventas}_k \times m \qquad \text{EBITDA}_k = \text{EBIT}_k + \text{D\&A}_k$$

$$\text{Impuestos}_k = \max(0,\ \text{EBIT}_k - \text{Intereses}_k)\times t$$

$$\text{BN}_k = \text{EBIT}_k - \text{Intereses}_k - \text{Impuestos}_k - \text{Min}_k + \text{Otros}$$

$$\text{FCF}_k = \text{EBITDA}_k - \text{Capex}_k - \text{Intereses}_k - \text{Impuestos}_k - \text{Min}_k - \text{Arrend}_k$$

$$\text{Acciones}_k = \text{Acciones}_{k-1}\,(1+a)\qquad \text{DN}_k = \text{DN}_0$$

La deuda neta es constante salvo que la ficha traiga su propia trayectoria (`deuda_neta_proy`).

**Capex.** En general crece con las ventas. Si el capex supera 1,5 veces la D&A (y la empresa no es «de flota»), converge linealmente hasta 1,15 veces la D&A en el año 5:

$$\frac{\text{Capex}_k}{\text{Ventas}_k} = c_0 + \big(1{,}15\,d_0 - c_0\big)\,\frac{k}{5}$$

donde $c_0$ y $d_0$ son capex/ventas y D&A/ventas del año base.

**Año base en crisis.** Las ventas vuelven en 2 años al nivel previo $V_0$:

$$\text{Ventas}_1 = \frac{V_{\text{base}} + V_0\,(1+g_1)}{2}\qquad \text{Ventas}_{k\ge2} = V_0 \prod_{j=1}^{k}(1+g_j)$$

**Margen objetivo** (empresas sin beneficio estable). El margen va en rampa lineal desde el actual $m_0$ hasta el objetivo del año 5:

$$m_k = m_0 + (m - m_0)\,\frac{k}{5}$$

---

## 4. Precio objetivo a 5 años y rentabilidad

Con $q$ = año 5, $A_5$ = acciones del año 5 y $\text{Caja}^{+} = \max(0, -\text{DN})$:

$$P_{\text{PER}} = \frac{\text{BN}_5\cdot\text{PER} + \text{Caja}^{+}}{A_5}\qquad P_{\text{P/FCF}} = \frac{\text{FCF}_5\cdot\text{P/FCF} + \text{Caja}^{+}}{A_5}$$

$$P_{\text{EV/EBITDA}} = \frac{\text{EBITDA}_5\cdot\text{EV/EBITDA} - \text{DN}}{A_5}\qquad P_{\text{EV/EBIT}} = \frac{\text{EBIT}_5\cdot\text{EV/EBIT} - \text{DN}}{A_5}$$

En PER y P/FCF la deuda no se resta, porque ya está en los intereses; la caja neta sí se suma.

$$P_{\text{elegido}} = \max(P_{\text{PER}},\ P_{\text{P/FCF}})\qquad \textbf{Referencia} = \frac{P_{\text{elegido}} + P_{\text{EV/EBITDA}}}{2}$$

Con «solo FCF» (contabilidad distorsionada), la referencia es $P_{\text{P/FCF}}$. EV/EBIT se muestra pero no entra en la referencia.

**Rentabilidad anual esperada** (v91: TIR exacta). Se compra hoy al precio $P_0$, se cobra cada año el dividendo de hoy $D = y\cdot P_0$ y se vende en el año $n$ (3 o 5) al valor de referencia:

$$-P_0 + \sum_{t=1}^{n}\frac{D}{(1+\text{TIR})^t} + \frac{\text{Referencia}_n}{(1+\text{TIR})^n} = 0$$

Sin dividendo es $(\text{Referencia}_n/P_0)^{1/n}-1$. Antes se sumaba $y$ aparte, lo que exageraba la rentabilidad cuando el precio sube mucho.

**Precio de entrada** para ganar $r$: el valor actual de lo que se cobra.

$$P_{\text{entrada}}(r) = \sum_{t=1}^{5}\frac{D}{(1+r)^t} + \frac{\text{Referencia}_5}{(1+r)^5}$$

**Veredicto** (sobre la rentabilidad a 5 años del escenario Conservador):
- **Compra**: ≥ el objetivo de Ajustes (15 %).
- **Watchlist**: ≥ el mínimo de Ajustes.
- **Cara**: por debajo del mínimo.

Si hay avisos graves en los datos, el veredicto se marca como «Provisional». Desde la v91, «Revisar» por el aviso de prima aparece también en la lista, en Inicio y en el informe, no solo en la ficha. Un salto de precio sin split registrado lo cambia a «Revisar».

---

## 5. Lecturas de contraste (no cambian el veredicto)

**Valor a su múltiplo de siempre** (corto plazo, sin crecimiento):

$$V_{\text{PER}} = \frac{\text{BN}\cdot\text{PER}_h + \text{Caja}^{+}}{A}\quad V_{\text{P/FCF}} = \frac{\text{FCF}\cdot\text{P/FCF}_h + \text{Caja}^{+}}{A}\quad V_{\text{EV/EBITDA}} = \frac{\text{EBITDA}\cdot\text{EV/EBITDA}_h - \text{DN}}{A}\quad V_{\text{EV/EBIT}} = \frac{\text{EBIT}\cdot\text{EV/EBIT}_h - \text{DN}}{A}$$

$$V = \text{mediana}(V_{\text{PER}}, V_{\text{P/FCF}}, V_{\text{EV/EBITDA}}, V_{\text{EV/EBIT}}),\qquad \text{Descuento} = 1 - \frac{\text{Precio}}{V}$$

- **Cifras usadas.** Si hay cifras de los últimos 12 meses, BN, FCF y EBIT se escalan por $k = \text{EBIT}_{12m} / \text{EBIT}_{\text{año base}}$.
- **Etiquetas.** «Chollo» si el descuento ≥ 20 %, «algo por debajo» si ≥ 0 %, «algo por encima» si > −20 %, «cara» en otro caso.
- **Aviso.** Se avisa si el múltiplo histórico supera 1,4 veces el actual (o es menor de 0,7 veces).

**DCF inverso** (Reverse DCF, a nivel accionista). Con $r = 10\,\%$, $g_T = 3\,\%$ y $\text{FCF}_0$ del año base (o el BN si el FCF ≤ 0), se resuelve el $g$ tal que:

$$\sum_{t=1}^{10}\frac{\text{FCF}_0(1+g)^t}{(1+r)^t} + \frac{\text{FCF}_0(1+g)^{10}(1+g_T)}{(r-g_T)(1+r)^{10}} = \text{Capitalización}$$

Ese $g$ se compara con el CAGR de ventas de 5 años.

**EPV, sin crecimiento (v85, Greenwald).** Con el margen y el tipo del escenario Conservador, un coste del capital $r = 10\,\%$ y el capex de mantenimiento igual a la D&A:

$$\text{EPV} = \frac{\text{Ventas}_0\cdot m\cdot(1-t) - \text{Min}}{r} - \text{DN}\qquad \text{Respaldo} = \frac{\text{EPV}/A}{\text{Precio}}$$

Indica qué parte del precio está respaldada por el negocio actual, sin crecer.

**PER de salida justificado (v85, McKinsey).** $\text{ROIC}$ = media de 3 años de $\text{EBIT}_R(1-t)/(\text{Patrimonio}+\text{Deuda}+\text{Arrendamientos}-\text{Caja})$. El crecimiento baja en línea recta desde el del año 5 hasta el 3 % en 10 años, y cada año se reinvierte $g/\text{ROIC}$:

$$\text{PER}_{\text{just}} = \sum_{t=1}^{10}\frac{E_t\,(1-g_t/\text{ROIC})}{(1+r)^t} + \frac{E_{10}(1+g_L)(1-g_L/\text{ROIC})}{(r-g_L)(1+r)^{10}},\qquad E_t=\prod_{j\le t}(1+g_j),\ g_L = 3\,\%$$

**Aviso «prima»** (solo en el Conservador): salta si el PER de salida supera 1,25 veces el justificado **y** 1,5 veces el PER de hoy. Es decir, la valoración cuenta con que el mercado vuelva a pagar una prima que ya no paga (ADBE con PER 46,5 frente a ~15). En ese caso, una «Compra» pasa a «Revisar». Una empresa de calidad que ya cotiza a su múltiplo de siempre no avisa. Las fichas marcadas como REIT (VICI, CTRE) no llevan ni PER justificado ni este aviso: su beneficio contable incluye la amortización de los inmuebles.

---

## 6. Múltiplos históricos («de siempre»)

Para cada uno de los últimos 10 ejercicios $j$ se toma:
- $P_j$: cierre del **mes de cierre del ejercicio** (diciembre, salvo que la ficha diga otro);
- $A_j$: acciones ajustadas por splits.

Con las cifras recurrentes de ese año (fórmulas de la sección 1):

$$\text{PER}_j = \frac{P_j A_j}{\text{BN}_j}\quad \text{P/FCF}_j = \frac{P_j A_j}{\text{FCF}_j}\quad \text{EV/EBITDA}_j = \frac{P_j A_j + \text{DN}_j}{\text{EBITDA}_j}\quad \text{EV/EBIT}_j = \frac{P_j A_j + \text{DN}_j}{\text{EBIT}_j}$$

- **Rango válido**: solo cuentan los valores dentro de PER 4-80, P/FCF 4-90, EV/EBITDA 3-60 y EV/EBIT 3-70.
- **Mediana**: exige al menos **5 años** válidos.
- **Inestabilidad**: el múltiplo se **descarta** si $(Q_3 - Q_1)/\text{mediana} > 0{,}8$.
- **Corrección manual**: se puede hacer en «Múltiplos históricos», y desde ahí volver a los calculados.

---

## 7. Métodos especiales

### Financieras (bancos, arrendadores, aseguradoras): ROTE y P/TBV

$$\text{TBV} = \text{Patrimonio} - \text{Fondo de comercio} - \text{Intangibles} - \text{Preferentes}\qquad \text{ROTE} = \frac{\text{BN}}{\text{TBV medio}}$$

$$\text{BN}_k = \frac{\text{ROTE}\cdot\text{TBV}_{k-1}}{1 - \text{ROTE}\,(1-p)/2}\qquad \text{TBV}_k = \text{TBV}_{k-1} + \text{BN}_k\,(1-p)$$

donde $p$ = (dividendos + recompras) / beneficio (media de 3 años, tope del 120 %).

**P/TBV justificado** (tope del múltiplo de salida), con $K_e = 10\,\%$ y $g = 3\,\%$:

$$\text{P/TBV}_{\text{justo}} = \max\!\left(0{,}3,\ \frac{\text{ROTE} - g}{K_e - g}\right)$$

- Las recompras se hacen al mayor entre el P/TBV de salida y el de mercado.
- $\text{Referencia} = \dfrac{P_{\text{PER}} + P_{\text{P/TBV}}}{2}$.
- Escenarios: pesimista ROTE ×0,75 y múltiplos ×0,7; optimista ROTE ×1,15 y múltiplos ×1,25.

### FCFA2S (compounders de software tipo Constellation)

- Se valora solo por el flujo libre para el accionista tras minoritarios: $\text{FCFA2S}_k = \text{FCFA2S}_{k-1}(1+g_k)$.
- $\text{Referencia} = \text{FCFA2S}_5 \times \text{P/FCFA2S} / A_5$.
- Múltiplos de salida por defecto: 20 / 26 / 30.

---

## 8. Fiabilidad de la ficha

$$\text{Puntuación} = \frac{1}{N}\sum_{\text{líneas críticas}} w,\qquad w = 1\ (\text{dato primario}),\ 0{,}7\ (\text{contrastado}),\ 0{,}4\ (\text{estimado})$$

- **Nivel**: «profunda» si todo es primario, «rápida» si no hay estimados, «rápida-estimada» en otro caso.
- **Avisos** que bajan la confianza: beneficio calculado ≠ reportado (> 4 %), tipos fiscales atípicos, saltos de más del 35 % en ventas, del 60 % en EBIT o del 12 % en acciones, precio viejo, posible split.

---

# Comparación con la base de conocimiento (6 obras)

Leyenda: ✅ lo usamos igual · 🟡 parecido o parcial · ❌ no está.

| Obra / herramienta | En Mi Cartera | Estado |
|---|---|---|
| **Graham · NCAV (net-net)** | No hay activo ni pasivo corriente en la ficha. | ❌ |
| **Graham · fórmula de crecimiento** $\text{EPS}(8{,}5+2g)\frac{4{,}4}{Y}$ | Solo en el **Cribado** (criterio D2, informativo), como **PER máximo** $= (8{,}5+2g)\cdot\frac{4{,}4}{Y}\cdot$ ajustes por cíclica y tamaño. $g$ = CAGR del BPA a 10 años (tope 20). $Y$ = **bono a 10 años de Ajustes** (Graham usaba el AAA corporativo). No da un valor por acción. | 🟡 |
| **Buffett · Owner Earnings** | Nuestro FCF = BN + D&A − **capex total** − arrendamientos. Es **más prudente** que Buffett, que solo resta el capex de mantenimiento; lo compensa en parte la convergencia del capex a 1,15× D&A. **No incluye ΔCirculante.** La SBC sí está, porque ya va dentro del EBIT. | 🟡 |
| **Buffett · descuento de Owner Earnings** | No se descuentan flujos: se usa un **múltiplo de salida + TIR**. El margen de seguridad sale del umbral de rentabilidad exigida (15 %), no de una tasa. | ❌ (otro enfoque) |
| **Buffett · test del 1 $ (ROIIC)** | Solo un aviso de «trampa de valor» si la rentabilidad del capital cae más de un 30 % en 3 años. No mide el ROIC incremental. | ❌ |
| **Damodaran · FCFF / FCFE** | El FCF se parece al FCFE (después de intereses), **sin ΔCirculante ni flujos de deuda**; la deuda neta se mantiene constante. | 🟡 |
| **Damodaran · g = Reinversión × ROIC** | **v85, en parte (aviso)**: avisa cuando el crecimiento se pagó con acciones nuevas (más del 5 % al año, sin splits). No lo cambia solo: el backtest no es concluyente. La fórmula completa (capex neto + circulante) / NOPAT × ROIC no se aplica: sin el circulante ni las compras de empresas, marcaría a casi toda empresa de software o servicios. | 🟡 |
| **Damodaran · DCF en dos etapas** | No hay DCF directo. El valor terminal es un **múltiplo de salida**, no una perpetuidad con $g \le r_f$. | ❌ |
| **McKinsey · ROIC y NOPLAT** | El ROIC solo se calcula en el Cribado: EBIT(1−t)/(patrimonio + deuda − caja). La valoración no lo usa. | 🟡 |
| **McKinsey · fórmula impulsora del valor** $\frac{\text{NOPLAT}(1-g/\text{ROIC})}{\text{WACC}-g}$ | **Sí en financieras** (tope del P/TBV). **v85 en industriales**: PER justificado en dos etapas; avisa y cambia «Compra» por «Revisar» si el múltiplo de salida supera 1,25 veces el justificado y 1,5 veces el de hoy. No limita el múltiplo solo: en el backtest no mejoró fuera de la muestra de diseño. | ✅ |
| **McKinsey · beneficio económico (EVA)** | No está. | ❌ |
| **Greenwald · valor de los activos** | No está. | ❌ |
| **Greenwald · EPV (g = 0)** | **v85**: EPV con el margen normalizado, r = 10 % y capex de mantenimiento = D&A; muestra el % del precio que respalda el negocio actual. Es una línea de contraste. | ✅ |
| **Greenwald · valor del crecimiento** | No se separa la parte del valor que viene del crecimiento. | ❌ |
| **Mauboussin · Reverse DCF** | **Sí**, el «DCF inverso»: 10 años, r 10 %, g terminal 3 %, a nivel accionista (capitalización, no EV). Despeja el crecimiento del **FCF**, no los tres disparadores (ventas, margen, inversión). El valor residual es de Gordon con 3 %, no NOPLAT/WACC. | 🟡 |

## Conclusión

El modelo de la app es un **modelo de múltiplos con horizonte de 5 años**. Desde la v85 incluye las tres restricciones económicas que faltaban, aplicadas **sin pasos nuevos**:
1. **Múltiplo de salida justificado** (McKinsey): un aviso, y «Revisar» en vez de «Compra» solo cuando la compra depende de volver a una prima perdida.
2. **Crecimiento comprado con acciones** (Damodaran): un aviso, sin cambiar el supuesto, porque el backtest no es concluyente.
3. **EPV** (Greenwald): una línea más en el control de realismo.

Siguen fuera, a propósito:
- NCAV y valor de reproducción de activos, porque la ficha no tiene el balance detallado.
- EVA.
- DCF directo.
- Reverse DCF en EV con los tres disparadores de Mauboussin.
- FCF con circulante.

## Qué dice el backtest (v93, 23-dic-2026)

### Cómo se mide
- **487 empresas de EE. UU.**, 26 fechas (2013-2025), con las cuentas tal como se publicaron, los precios de ese día y los dividendos.
- **Tres muestras**: diseño (91, para elegir), validación (211 del S&P 500 de 2018) y confirmación (185 medianas de 2018). Cada idea se elige en diseño y se comprueba en las otras.
- **Medida principal**: si el modelo ordena bien las empresas **dentro de cada fecha** (IC, de −1 a 1; 0 = azar).

El backtest anterior (v77-v91) **no era válido**: premiaba el optimismo (multiplicar todos los múltiplos por 1,2 «mejoraba» el resultado) y le faltaban las ventas de 2016 y 2017 de muchas empresas. Sus conclusiones quedan sustituidas por estas.

### Qué puede y qué no puede decirte la rentabilidad estimada
Con los supuestos **automáticos**, en las 396 empresas de validación y confirmación a 3 años:

| El modelo preveía | Rindió (mediana anual) | Llegó al 15 % | Perdió dinero |
|---|---|---|---|
| Menos del 0 % | 9,0 % | 36 % | 26 % |
| 0-10 % | 8,2-9,0 % | 33 % | 28 % |
| 10-15 % | 8,7 % | 34 % | 30 % |
| 15 % o más | 7,9 % | 39 % | 34 % |

**La rentabilidad estimada no distinguió a las que más subieron** (IC −0,06 a 3 años). Un «≥ 15 %» automático es un punto de partida para estudiar la empresa, no un pronóstico ni una razón suficiente para comprar.

Por piezas, a 3 años (correlación entre lo supuesto y lo ocurrido):

| Pieza | Acierto |
|---|---|
| Margen | 0,67 |
| Vuelta del múltiplo a su historia | 0,37 |
| Crecimiento | 0,12 |

**Dónde aportas tú**: con el EBIT futuro real, el mismo método sí ordena bien (IC 0,37, positivo en las 22 fechas). Lo que decide es acertar con el beneficio futuro, sobre todo con el crecimiento.

### Ideas probadas
| Idea | Obra | Resultado |
|---|---|---|
| Crecimiento a medio camino del 4 % | Mauboussin; Chan, Karceski y Lakonishok | ✅ **Aplicada**: menos error en ventas en las tres muestras |
| Múltiplo de salida entre el histórico y el de hoy | Damodaran | ❌ Mejoraba en diseño, no en validación |
| Tope del múltiplo por el ROIC | McKinsey | ❌ Igual; se queda como aviso |
| Puntos de calidad (ROIC, margen, recompras) | Greenblatt; Novy-Marx | ❌ Buena pinta en validación (IC 0,10); en confirmación, no concluyente (0,04, intervalo de −0,03 a 0,10) |
| Solo EV/EBITDA, EV/EBIT, PER o P/FCF; mediana o media de los cuatro | Gray y Vogel; Loughran y Wellman | ❌ Sin mejora clara en diseño |
| Margen medio de 5 años | Graham y Dodd; Greenwald | ❌ Sin mejora clara en diseño |
| Propuestas de la v91 (mediana, P/FCF, D&A del capex, deuda dinámica) | — | ❌ Ni mejoran ni empeoran de forma consistente |

### Límites
- Las muestras no incluyen las empresas que quebraron o fueron compradas y ya no tienen precios: las rentabilidades reales salen algo altas.
- 2013-2025 fue un periodo malo para las acciones baratas; otro periodo podría dar otro resultado.
- Las ventanas de 3 y 5 años se solapan: 22 fechas equivalen a unas 4 independientes.
- Mide los supuestos automáticos, no tus ajustes. No cubre bancos, seguros, margen objetivo ni FCFA2S.

Para repetirlo: `tests/backtest_v93.js`, `backtest_fundamentales.js`, `backtest_calidad.js`, `backtest_auditoria.js` y `backtest_calibracion.js`.
