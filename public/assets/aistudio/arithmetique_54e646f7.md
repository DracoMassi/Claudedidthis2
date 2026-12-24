---
matiere: maths
niveau: mpsi
chapitre: Arithmétique
source: Arithmétique.pdf (p. 1-20)
statut: verifie
---
# Arithmétique

<!-- page 1 -->
Chapitre 20 : arithmétique dans $\Z$.

Le théorème de division euclidienne d'un entier relatif par un entier naturel non nul est à revoir au chapitre 17 sur les groupes !

## I. Divisibilité

> **Définition.** Soit $(a, b) \in \Z^2$, $b$ divise $a$ $\iff \exists q \in \Z, a = bq$. On dit aussi que $b$ est un diviseur de $a$ ou que $a$ est un multiple de $b$.

> **Notation.** $b \mid a$

> **Proposition.** La relation de divisibilité dans $\Z$ est réflexive ($\forall z \in \Z, z \mid z$) et transitive ($\forall (a, b, c) \in \Z^3$, $(a \mid b \text{ et } b \mid c) \implies (a \mid c)$).

> **Démonstration.** $\forall (a, b, c) \in \Z^3$. Comme $a = a \times 1$ et $1 \in \Z$, par définition, $a \mid a$.
> Si $a \mid b$ et $b \mid c$ alors, par définition, il existe $(q, q') \in \Z^2$ tels que $b = aq$ et $c = bq'$ donc $c = aqq'$. Comme $qq' \in \Z$, par définition, $a \mid c$.

> **Remarque.** La relation de divisibilité dans $\Z$ n'est pas symétrique ! Exemple : $1$ divise $2$, mais $2$ ne divise pas $1$ !
> La relation de divisibilité dans $\Z$ n'est pas non plus antisymétrique ! Exemple : $1$ divise $-1$ et $-1$ divise $1$, mais $1 \neq -1$.

> **Proposition.** Soit $(a, b) \in \Z^2$. Alors $(a \mid b \text{ et } b \mid a) \iff (b = a \text{ ou } b = -a)$.

> **Démonstration.** 
> $\implies$ Si $a \mid b$ et $b \mid a$, alors, par définition, il existe $(q, q') \in \Z^2$ tels que $b = aq$ et $a = bq'$ donc $a = aqq'$ et il y a deux cas :
> * Ou bien $a = 0$ et $b = aq = 0$ donc $b = a$.
> * Ou bien $a \neq 0$ et $1 = qq'$ donc $qq' \in \{1, -1\}$ car $q$ et $q'$ sont des entiers relatifs, donc $b = a$ ou $b = -a$.
> 
> $\impliedby$ Si $b = a$, alors $a \mid b$ car $b = a \times 1$ et $b \mid a$ car $a = b \times 1$.
> Si $b = -a$, alors $a \mid b$ car $b = a \times (-1)$ et $b \mid a$ car $a = b \times (-1)$.

> **Conséquence (principe de double divisibilité dans $\Z$).** Soit $(a, b) \in \N^* \times \Z$. Alors $(a \mid b \text{ et } b \mid a) \iff (b = a)$.

> **Proposition.**
> 1. $\forall a \in \Z$, $a \mid a$, $a \mid -a$ et $a \mid 0$.
> 2. $\forall a \in \Z$, $1 \mid a$ et $-1 \mid a$.
> 3. $\forall (a, b, c) \in \Z^3$, $(a \mid b) \implies (a \mid bc)$.
> 4. $\forall (a, b, c, u, v) \in \Z^5$, $(a \mid b \text{ et } a \mid c) \implies (a \mid bu + cv)$.
> 5. $\forall (a, b) \in \Z^2$, $(a \mid b) \implies (|a| \mid |b|)$.

> **Démonstration.**
> 1. $a = a \times 1$, $-a = a \times (-1)$ et $0 = a \times 0$. Comme $1, -1, 0 \in \Z$, par définition, $a \mid a$, $a \mid -a$ et $a \mid 0$.
> 2. $a = 1 \times a$ et $a = (-1) \times (-a)$. Comme $a, -a \in \Z$, par définition, $1 \mid a$ et $-1 \mid a$.
> 3. Si $a \mid b$ alors, par définition, il existe $q \in \Z$ tel que $b = aq$. D'où $bc = aqc$. Comme $qc \in \Z$, par définition, $a \mid bc$.
> 4. Si $a \mid b$ et $a \mid c$ alors, par définition, il existe $(q, q') \in \Z^2$ tels que $b = aq$ et $c = aq'$ donc $bu + cv = a(qu + q'v)$. Comme $qu + q'v \in \Z$, par définition, $a \mid bu + cv$.
> 5. Si $a \mid b$ alors, par définition, il existe $q \in \Z$ tel que $b = aq$. D'où $|b| = |a||q|$. Comme $|q| \in \Z$, par définition, $|a| \mid |b|$.

## II. Congruences modulo un entier naturel non nul $n$

> **Définition.** Soit $(a, b) \in \Z^2$, $a$ est congru à $b$ modulo $n$ $\iff \exists k \in \Z, a = b + kn \iff n \mid a - b$.

> **Notation.** $a \equiv b [n]$ ou $a \equiv b \bmod n$

> **Proposition.** La relation de congruence modulo $n$ dans $\Z$ est une relation d'équivalence, c'est-à-dire qu'elle est :
> 1. Réflexive : $\forall a \in \Z$, $a \equiv a [n]$.
> 2. Symétrique : $\forall (a, b) \in \Z^2$, $(a \equiv b [n]) \implies (b \equiv a [n])$.
> 3. Transitive : $\forall (a, b, c) \in \Z^3$, $((a \equiv b [n]) \text{ et } (b \equiv c [n])) \implies (a \equiv c [n])$.

> **Démonstration.**
> 1. Comme $n \mid a - a$ (car $a - a = 0 = 0 \times n$), par définition, $a \equiv a [n]$.
> 2. Si $a \equiv b [n]$, alors, par définition, il existe $k \in \Z$ tel que $a = b + kn$, donc $b = a + (-k)n$. Comme $-k \in \Z$, par définition, $b \equiv a [n]$.
> 3. Si $a \equiv b [n]$ et $b \equiv c [n]$, alors, par définition, $n \mid a - b$ et $n \mid b - c$, donc $n \mid (a - b) + (b - c)$.
> Ainsi, $n \mid a - c$, donc, par définition, $a \equiv c [n]$.

> **Proposition.** La relation de congruence modulo $n$ est compatible avec les opérations, à savoir avec :
> 1. L'addition : $\forall (a, b, c, d) \in \Z^4$, $(a \equiv b [n] \text{ et } c \equiv d [n]) \implies (a + c \equiv b + d [n])$.
> 2. La multiplication : $\forall (a, b, c, d) \in \Z^4$, $(a \equiv b [n] \text{ et } c \equiv d [n]) \implies (ac \equiv bd [n])$.
> 3. L'élévation à la puissance : $\forall N \in \N^*, \forall (a, b) \in \Z^2$, $(a \equiv b [n]) \implies (a^N \equiv b^N [n])$.

<!-- page 2 -->
> **Démonstration.**
> 1. Si $a \equiv b [n]$ et $c \equiv d [n]$, alors, par définition, $n \mid a - b$ et $n \mid c - d$, donc $n \mid (a + c) - (b + d)$, c'est-à-dire $a + c \equiv b + d [n]$.
> 2. **Remarque préliminaire :** Si $\alpha \equiv \beta [n]$, alors, pour tout $q \in \Z$, $q\alpha \equiv q\beta [n]$.
> En effet, par définition, il existe $k \in \Z$ tel que $\alpha = \beta + kn$, donc $q\alpha = q\beta + qkn$. Comme $qk \in \Z$, par définition, $q\alpha \equiv q\beta [n]$.
> Si $a \equiv b [n]$ et $c \equiv d [n]$, alors, d'après la remarque précédente, $ac \equiv bc [n]$ et $bc \equiv bd [n]$, donc, par transitivité, $ac \equiv bd [n]$.
> 3. Si $a \equiv b [n]$, notons $P(N)$ la proposition : « $a^N \equiv b^N [n]$ ». $P(1)$ est vraie par hypothèse. Supposons que $P(N)$ soit vraie pour un $N \in \N^*$. Alors, d'après le point 2, comme $a \equiv b [n]$ et $a^N \equiv b^N [n]$, on a $a^{N+1} \equiv b^{N+1} [n]$, donc $P(N+1)$ est vraie. Par récurrence, $\forall N \in \N^*, P(N)$ est vraie.

<!-- page 3 -->
## III. Nombres premiers

> **Remarque.**
> * $0$ a une infinité de diviseurs car tous les entiers relatifs divisent $0$.
> * Si $a$ est un entier relatif non nul, alors $a$ a seulement un nombre fini de diviseurs, et même au plus $2|a|$.

> **Démonstration.** Soient $a \in \Z^*$ et $d \in \Z$ tels que $d \mid a$. Par définition, il existe $q \in \Z$ tel que $a = dq$. Comme $a \neq 0$, on a $q \neq 0$, donc $d = \frac{a}{q}$, d'où $|d| = \frac{|a|}{|q|}$. Comme $q \in \Z^*$, on a $|q| \ge 1$, donc $\frac{1}{|q|} \le 1$. En multipliant par $|a| > 0$, on obtient $|d| = \frac{|a|}{|q|} \le |a|$. Comme $d \in \Z$, $d \in \{-|a|, \dots, -1, 1, \dots, |a|\}$, et $d$ prend donc au plus $2|a|$ valeurs.

> **Remarque.** Il existe des entiers relatifs non nuls qui ont exactement $2|a|$ diviseurs ! Par exemple, pour $a = 2$, on a $2|2| = 4$ diviseurs : $-2, -1, 1$ et $2$.

> **Définition.** Un nombre premier $p$ est un entier supérieur ou égal à $2$ qui a exactement quatre diviseurs dans $\Z$, à savoir $-p, -1, 1$ et $p$, c'est-à-dire exactement deux diviseurs dans $\N$, à savoir $1$ et $p$.

> **Exemples.** Les premiers nombres premiers sont $2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31$.

> **Définition.** Un entier $n \ge 2$ est dit composé s'il n'est pas premier, c'est-à-dire s'il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le n$ et $n = n_1 n_2$, ou encore si $n$ admet au moins un diviseur positif non trivial (distinct de $1$ et de $n$).

> **Propriété.** Soit $n \in \N^*$ tel que $n \ge 2$. Il existe un nombre premier $p$ tel que $p \mid n$.

> **Démonstration.** Pour tout $n \ge 2$, notons $P(n)$ la proposition : « $\forall k \in \llbracket 2, n \rrbracket$, il existe un nombre premier $p_k$ tel que $p_k \mid k$ ».
> * **Initialisation ($n = 2$) :** $P(2)$ est vraie car $2$ est divisible par $2$, qui est premier.
> * **Hérédité :** supposons $P(n)$ vraie pour un entier $n \ge 2$. Montrons que $P(n+1)$ est vraie. Soit $k \in \llbracket 2, n+1 \rrbracket$.
> * Si $k \in \llbracket 2, n \rrbracket$, alors, par l'hypothèse de récurrence $P(n)$, $k$ admet un diviseur premier.
> * Si $k = n + 1$ :
>   * Soit $n + 1$ est premier, et dans ce cas $n + 1 \mid n + 1$.
>   * Soit $n + 1$ est composé, ce qui signifie qu'il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le n + 1$ avec $n + 1 = n_1 n_2$. En particulier, $n_1 \in \llbracket 2, n \rrbracket$. Par l'hypothèse $P(n)$, $n_1$ admet un diviseur premier $p$. Puisque $p \mid n_1$ et $n_1 \mid n + 1$, par transitivité, $p \mid n + 1$.
> 
> Dans tous les cas, tout $k \in \llbracket 2, n + 1 \rrbracket$ admet un diviseur premier, donc $P(n+1)$ est vraie. Par le principe de récurrence, $\forall n \ge 2, P(n)$ est vraie.

<!-- page 4 -->
> **Corollaire.** L'ensemble des nombres premiers est infini.

> **Démonstration.** Raisonnons par l'absurde en supposant qu'il existe un nombre fini de nombres premiers, que l'on note $p_1, p_2, \dots, p_N$ avec $N \in \N^*$. Considérons l'entier $Q = \prod_{k=1}^N p_k + 1$. D'après la propriété précédente, comme $Q \ge 2$, il existe un nombre premier $p$ tel que $p \mid Q$. Ce nombre premier $p$ doit être l'un des $p_i$ (car la liste $p_1, \dots, p_N$ est supposée exhaustive). Ainsi, $i \in \llbracket 1, N \rrbracket$ tel que $p = p_i$. Par conséquent, $p_i \mid Q$ et $p_i \mid \prod_{k=1}^N p_k$. Par différence, $p_i$ divise leur différence, c'est-à-dire $p_i \mid 1$, ce qui est absurde pour un nombre premier. L'ensemble des nombres premiers est donc infini.

> **Méthode. — Comment savoir si un nombre est premier ?** Exemple : $419$.
> Si $419$ est composé, il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le 419$ et $n_1 n_2 = 419$. D'où $n_1^2 \le 419$, soit $n_1 \le \lfloor\sqrt{419}\rfloor = 20$. Donc $n_1 \ge 2$ est un diviseur composé, et il existe un nombre premier $p \le \lfloor\sqrt{419}\rfloor$ tel que $p \mid 419$.
> 
> On teste les nombres premiers $p \in \{2, 3, 5, 7, 11, 13, 17, 19\}$ :
> * $2 \nmid 419$, $3 \nmid 419$, $5 \nmid 419$.
> * Pour $7$ : $419 = 7 \times 59 + 6$, donc $7 \nmid 419$.
> * Critère de $11$ : somme alternée des chiffres, $9 - 1 + 4 = 12$, donc $11 \nmid 419$.
> * Pour $13$ : $419 = 13 \times 32 + 3$, donc $13 \nmid 419$.
> * Pour $17$ : $419 = 17 \times 24 + 11$, donc $17 \nmid 419$.
> * Pour $19$ : $419 = 19 \times 22 + 1$, donc $19 \nmid 419$.
> 
> $419$ est donc premier.

Crible d'Ératosthène ($276$ av. J.-C. — $194$ av. J.-C.).

[Figure : crible d'Ératosthène avec les nombres de $1$ à $50$]

Soit $\pi(n)$ le nombre de nombres premiers $\le n$. On a $\pi(50) = 15$. Le rapport $\frac{\pi(n)}{n}$ est la proportion de nombres premiers entre $1$ et $n$.
* **Nombres premiers jumeaux :** $3$ et $5$, $5$ et $7$, $11$ et $13$, $17$ et $19$, $29$ et $31$, $41$ et $43$, etc. On conjecture qu'il y en a une infinité.
* **Conjecture de Goldbach :** Tout entier pair $n \ge 4$ est la somme de deux nombres premiers.

## III. Nombres premiers

> **Remarque.**
> * $0$ a une infinité de diviseurs car tous les entiers relatifs divisent $0$.
> * Si $a$ est un entier relatif non nul, alors $a$ a seulement un nombre fini de diviseurs, et même au plus $2|a|$.

> **Démonstration.** 
> Soient $a \in \Z^*$ et $d \in \Z$ tels que $d \mid a$.
> Par définition, il existe $q \in \Z$ tel que $a = dq$. Comme $a \neq 0$, on a $q \neq 0$, donc $d = \frac{a}{q}$, d'où $|d| = \frac{|a|}{|q|}$. 
> Comme $q \in \Z^*$, on a $|q| \ge 1$, donc $\frac{1}{|q|} \le 1$.
> En multipliant par $|a| > 0$, on obtient $|d| = \frac{|a|}{|q|} \le |a|$. 
> Comme $d \in \Z$, $d \in \{-|a|, \dots, -1, 1, \dots, |a|\}$, et $d$ prend donc au plus $2|a|$ valeurs.

> **Remarque.** 
> Il existe des entiers relatifs non nuls qui ont exactement $2|a|$ diviseurs ! Par exemple, pour $a = 2$, on a $2|2| = 4$ diviseurs : $-2, -1, 1$ et $2$.

> **Définition.** 
> Un nombre premier $p$ est un entier supérieur ou égal à $2$ qui a exactement quatre diviseurs dans $\Z$, à savoir $-p, -1, 1$ et $p$, c'est-à-dire exactement deux diviseurs dans $\N$, à savoir $1$ et $p$.

> **Exemples.** 
> Les premiers nombres premiers sont $2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31$.

> **Définition.** 
> Un entier $n \ge 2$ est dit composé s'il n'est pas premier, c'est-à-dire s'il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le n$ et $n = n_1 n_2$, ou encore si $n$ admet au moins un diviseur positif non trivial (distinct de $1$ et de $n$).

> **Propriété.** 
> Soit $n \in \N^*$ tel que $n \ge 2$. Il existe un nombre premier $p$ tel que $p \mid n$.

> **Démonstration.** 
> Pour tout $n \ge 2$, notons $P(n)$ la proposition : « $\forall k \in \llbracket 2, n \rrbracket$, il existe un nombre premier $p_k$ tel que $p_k \mid k$ ».
> * **Initialisation ($n = 2$) :** $P(2)$ est vraie car $2$ est divisible par $2$, qui est premier.
> * **Hérédité :** supposons $P(n)$ vraie pour un entier $n \ge 2$. Montrons que $P(n+1)$ est vraie. Soit $k \in \llbracket 2, n+1 \rrbracket$.
>   * Si $k \in \llbracket 2, n \rrbracket$, alors, par l'hypothèse de récurrence $P(n)$, $k$ admet un diviseur premier.
>   * Si $k = n+1$ :
>     * Soit $n+1$ est premier, et dans ce cas $n+1 \mid n+1$.
>     * Soit $n+1$ est composé, ce qui signifie qu'il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le n+1$ avec $n+1 = n_1 n_2$. En particulier, $n_1 \in \llbracket 2, n \rrbracket$. Par l'hypothèse $P(n)$, $n_1$ admet un diviseur premier $p$. Puisque $p \mid n_1$ et $n_1 \mid n+1$, par transitivité, $p \mid n+1$.
> 
> Dans tous les cas, tout $k \in \llbracket 2, n+1 \rrbracket$ admet un diviseur premier, donc $P(n+1)$ est vraie. Par le principe de récurrence, $\forall n \ge 2, P(n)$ est vraie.

> **Corollaire.** 
> L'ensemble des nombres premiers est infini.

> **Démonstration.** 
> Raisonnons par l'absurde en supposant qu'il existe un nombre fini de nombres premiers, que l'on note $p_1, p_2, \dots, p_N$ avec $N \in \N^*$. 
> Considérons l'entier $Q = \prod_{k=1}^N p_k + 1$. 
> D'après la propriété précédente, comme $Q \ge 2$, il existe un nombre premier $p$ tel que $p \mid Q$. 
> Ce nombre premier $p$ doit être l'un des $p_i$ (car la liste $p_1, \dots, p_N$ est supposée exhaustive). 
> Ainsi, il existe $i \in \llbracket 1, N \rrbracket$ tel que $p = p_i$. 
> Par conséquent, $p_i \mid Q$ et $p_i \mid \prod_{k=1}^N p_k$. 
> Par différence, $p_i$ divise leur différence, c'est-à-dire $p_i \mid 1$, ce qui est absurde pour un nombre premier. 
> L'ensemble des nombres premiers est donc infini.

---

> **Méthode. — Comment savoir si un nombre est premier ?** Exemple : $419$.
> 
> Si $419$ est composé, il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le 419$ et $n_1 n_2 = 419$. 
> D'où $n_1^2 \le 419$, soit $n_1 \le \lfloor\sqrt{419}\rfloor = 20$. 
> Donc $n_1 \ge 2$ est un diviseur composé, et il existe un nombre premier $p \le \lfloor\sqrt{419}\rfloor$ tel que $p \mid 419$.
> 
> On teste les nombres premiers $p \in \{2, 3, 5, 7, 11, 13, 17, 19\}$ :
> * $2 \nmid 419$, $3 \nmid 419$, $5 \nmid 419$.
> * Pour $7$ : $419 = 7 \times 59 + 6$, donc $7 \nmid 419$.
> * Critère de $11$ : somme alternée des chiffres, $9 - 1 + 4 = 12$, donc $11 \nmid 419$.
> * Pour $13$ : $419 = 13 \times 32 + 3$, donc $13 \nmid 419$.
> * Pour $17$ : $419 = 17 \times 24 + 11$, donc $17 \nmid 419$.
> * Pour $19$ : $419 = 19 \times 22 + 1$, donc $19 \nmid 419$.
> 
> $419$ est donc premier.

Crible d'Ératosthène ($276$ av. J.-C. — $194$ av. J.-C.).

[Figure : crible d'Ératosthène avec les nombres de $1$ à $50$]

Soit $\pi(n)$ le nombre de nombres premiers $\le n$. On a $\pi(50) = 15$. Le rapport $\frac{\pi(n)}{n}$ est la proportion de nombres premiers entre $1$ et $n$.

* **Nombres premiers jumeaux :** $3$ et $5$, $5$ et $7$, $11$ et $13$, $17$ et $19$, $29$ et $31$, $41$ et $43$, etc. On conjecture qu'il y en a une infinité.
* **Conjecture de Goldbach :** Tout entier pair $n \ge 4$ est la somme de deux nombres premiers.

> **Théorème.** 
> $$\forall n \ge 2, \exists k \in \N^*, \exists (a_1, \dots, a_k) \in (\N^*)^k, \exists! (p_1, \dots, p_k) \text{ premiers avec } p_1 < \dots < p_k \text{ tels que } n = \prod_{i=1}^k p_i^{a_i}$$

Cette écriture unique de $n$ est nommée **décomposition en facteurs premiers** (ou écriture primaire).

* **Existence :** admise ou par récurrence forte.
* **Unicité :** par récurrence (démonstration vue plus tard).

> **Exemple.** Pour $840$ :
> $$840 = 2^3 \times 3^1 \times 5^1 \times 7^1$$

> **Remarque (BO).** Les démonstrations concernant l'unicité de la décomposition en facteurs premiers reposent généralement sur le lemme de Gauss, qui nécessite l'algorithme d'Euclide et le théorème de Bézout (souvent traités juste après ou en début de sup).

---

<!-- page 3 -->

> **Propriété.** Soit $n \in \N^*$ tel que $n \ge 2$. Il existe un nombre premier $p$ tel que $p \mid n$.

> **Démonstration.**
> Pour tout $n \ge 2$, notons $P(n) =$ « $\forall k \in \llbracket 2, n \rrbracket$, il existe un nombre premier $p_k$ tel que $p_k \mid k$ ».
> 
> * **Initialisation ($n = 2$) :** $P(2)$ est vraie car $2$ est divisible par $2$, qui est premier.
> * **Hérédité :** supposons $P(n)$ vraie pour un entier $n \ge 2$. Montrons que $P(n+1)$ est vraie. Soit $k \in \llbracket 2, n+1 \rrbracket$.
>   * Si $k \in \llbracket 2, n \rrbracket$, alors, par l'hypothèse de récurrence $P(n)$, $k$ admet un diviseur premier.
>   * Si $k = n+1$ :
>     * Soit $n+1$ est premier, et dans ce cas $n+1 \mid n+1$.
>     * Soit $n+1$ est composé, ce qui signifie qu'il existe $n_1, n_2$ tels que $2 \le n_1 \le n_2 \le n+1$ avec $n+1 = n_1 n_2$. En particulier, $n_1 \in \llbracket 2, n \rrbracket$. Par l'hypothèse $P(n)$, $n_1$ admet un diviseur premier $p$. Puisque $p \mid n_1$ et $n_1 \mid n+1$, par transitivité, $p \mid n+1$.
> 
> Dans tous les cas, tout $k \in \llbracket 2, n+1 \rrbracket$ admet un diviseur premier, donc $P(n+1)$ est vraie. Par le principe de récurrence, $\forall n \ge 2, P(n)$ est vraie.

> **Corollaire.** L'ensemble des nombres premiers est infini.

> **Démonstration.**
> Raisonnons par l'absurde en supposant qu'il existe un nombre fini de nombres premiers, que l'on note $p_1, p_2, \dots, p_N$ avec $N \in \N^*$.
> Considérons l'entier $Q = \prod_{k=1}^N p_k + 1$. D'après la propriété précédente, comme $Q \ge 2$, il existe un nombre premier $p$ tel que $p \mid Q$.
> Ce nombre premier $p$ doit être l'un des $p_i$ (car la liste $p_1, \dots, p_N$ est supposée exhaustive). Ainsi, il existe $i \in \llbracket 1, N \rrbracket$ tel que $p = p_i$.
> Par conséquent, $p_i \mid Q$ et $p_i \mid \prod_{k=1}^N p_k$. Par différence, $p_i$ divise leur différence, c'est-à-dire $p_i \mid 1$, ce qui est absurde pour un nombre premier.
> L'ensemble des nombres premiers est donc infini.

---

<!-- page 4 -->

> **Méthode.** Étude pratique de la primalité de $419$.
> 
> S'il est composé, il existe $2 \le n_1 \le n_2 \le n$ tels que $n_1 n_2 = 419$.
> D'où $n_1^2 \le 419$, ce qui donne $n_1 \le \lfloor \sqrt{419} \rfloor = 20$. 
> Donc $n_1 \ge 2$, et il existe un nombre premier $p \le \lfloor \sqrt{419} \rfloor$ tel que $p \mid 419$.
> 
> On teste les valeurs de $p \in \{2, 3, 5, 7, 11, 13, 17, 19\}$.

Test de divisibilité par $7$ :
$$
\begin{array}{r|l}
419 & 7 \\
\hline
35 & 59 \\
069 & \\
63 & \\
06 & 
\end{array}
$$
On a $7 \nmid 419$.

Critère de $11$ : somme alternée des chiffres : $9 - 1 + 4 = 12$, donc $11 \nmid 419$.

Tests de divisibilité par $13$, $17$ et $19$ :
$$
\begin{array}{r|l}
419 & 13 \\
\hline
39\downarrow & 32 \\
029 & \\
26 & \\
03 &
\end{array}
\quad
\begin{array}{r|l}
419 & 17 \\
\hline
34\uparrow & 24 \\
079 & \\
68 & \\
11 & 
\end{array}
\quad
\begin{array}{r|l}
419 & 19 \\
\hline
38 & 22 \\
39 & \\
01 &
\end{array}
$$

Conclusion : $419$ est premier.

Crible d'Ératosthène ($276$ av. J.-C. - $194$ av. J.-C.).

[Figure : crible d'Ératosthène avec les nombres de $1$ à $50$]


<!-- page 5 -->


## 1. Nombres premiers et décomposition

On note $\pi(n)$ le nombre de nombres premiers inférieurs ou égaux à $n$ :
$$\pi(n) = \text{le nombre de nombres premiers } \le n$$

> **Exemple.** 
> $\pi(50) = 15$ et $\frac{\pi(n)}{n}$ représente la probabilité qu'un nombre choisi au hasard entre $1$ et $n$ soit premier.

> **Remarque (Nombres premiers jumeaux).** 
> Il existe une infinité de paires de nombres premiers jumeaux (différant de $2$) :
> $3 \text{ et } 5$, $5 \text{ et } 7$, $11 \text{ et } 13$, $17 \text{ et } 19$, $29 \text{ et } 31$, $41 \text{ et } 43$, etc.

> **Conjecture (Riemann-Goldbach).** 
> Tout entier $n \ge 4$ pair est la somme de $2$ nombres premiers.

> **Théorème.** 
> $\forall n \ge 2, \; \exists k \in \N^*, \; \exists (a_1, a_2 \dots a_k) \in (\N^*)^k, \; \exists ! (p_1 < \dots < p_k \text{ premiers}) \text{ tq } n = \prod_{i=1}^k p_i^{a_i}$.

Cette écriture unique de $n$ est nommée **écriture primaire** (ou décomposition en facteurs premiers). 
L'existence se démontre par récurrence, et l'unicité sera démontrée plus loin.

> **Exemple.** Décomposition de $840$ par divisions successives :
> 
> $$
> \begin{array}{r|l}
> 840 & 2 \\
> 420 & 2 \\
> 210 & 2 \\
> 105 & 3 \\
> 35 & 5 \\
> 7 & 7 \\
> 1 &
> \end{array}
> $$
> 
> On obtient ainsi : $840 = 2^3 \times 3^1 \times 5^1 \times 7^1$.

<!-- page 6 -->
<!-- page 7 -->
<!-- page 8 -->
<!-- page 9 -->
<!-- page 10 -->

<!-- page 1 -->

## 2. Propriétés du PGCD

Soit $(a,b) \in \mathbb{Z}^{*2}$. Les diviseurs communs à $a$ et $b$ sont exactement les diviseurs de $\text{PGCD}(a,b)$. Autrement dit :
$$ \forall d \in \mathbb{Z}^*, \quad (d \mid a \text{ et } d \mid b) \iff d \mid (a \land b) $$

> **Démonstration.**
> - **Sens $\Leftarrow$ :** Supposons $d \mid (a \land b)$. Comme $(a \land b) \mid a$ et $(a \land b) \mid b$, la transitivité de la divisibilité implique directement $d \mid a$ et $d \mid b$.
> - **Sens $\Rightarrow$ :** Supposons $d \mid a$ et $d \mid b$. Par le théorème de Bézout, il existe $(u,v) \in \mathbb{Z}^2$ tel que $au + bv = a \land b$. Puisque $d$ divise $a$ et $b$, $d$ divise toute combinaison linéaire $au + bv$, donc $d \mid (a \land b)$.

### Propriétés fondamentales

1. $\forall (a,b) \in \mathbb{Z}^{*2}, \quad a \land b = b \land a$
2. $\forall (a,b) \in \mathbb{Z}^{*2}, \quad a \land b = \abs{a} \land \abs{b}$
3. $(a \land b) \mid a \quad \text{et} \quad (a \land b) \mid b$
4. **Homogénéité du PGCD :** $\forall (a,b,c) \in \mathbb{Z}^{*3}, \quad ac \land bc = \abs{c} \, (a \land b)$
5. $\forall (a,b) \in \mathbb{Z}^{*2}, \quad (a \mid b \implies a \land b = \abs{a})$

> **Démonstration (Homogénéité).** Montrons que $ac \land bc = \abs{c} \, a \land b$.
> - **Première inclusion :** Montrons que $\abs{c} \, (a \land b) \mid (ac \land bc)$. 
>   On a $a \land b \mid a$ et $a \land b \mid b$, ce qui implique par multiplication par $\abs{c}$ que $\abs{c} \, (a \land b) \mid ac$ et $\abs{c} \, (a \land b) \mid bc$.

---

<!-- page 2 -->

> - **Seconde inclusion :** Montrons que $(ac \land bc) \mid \abs{c} \, (a \land b)$.
>   Par Bézout, il existe $(u,v) \in \mathbb{Z}^2$ tel que $au + bv = a \land b$. 
>   En multipliant par $c$, on obtient $acu + bcv = c \, (a \land b)$, d'où le résultat par divisibilité.

> **Propriété utile.**
> Soit $(a,b) \in \mathbb{Z}^{*2}$. 
> Il existe un unique couple $(a_1, b_1) \in \mathbb{Z}^{*2}$ tel que :
> $$\begin{cases} a = (a \land b) a_1 \\ b = (a \land b) b_1 \\ a_1 \land b_1 = 1 \end{cases}$$

> **Démonstration.**
> $\text{PGCD}(a,b) = \text{PGCD}((a \land b)a_1, (a \land b)b_1) = \text{PGCD}(a,b) \, \text{PGCD}(a_1, b_1)$, ce qui simplifie en $\text{PGCD}(a_1, b_1) = 1$.

> **Théorème (Lien PPCM – PGCD).**
> $\forall (a,b) \in \mathbb{Z}^{*2}, \quad \text{PGCD}(a,b) \times \text{PPCM}(a,b) = \abs{ab}$.

---

## III. Entiers relatifs non nuls premiers entre eux

### 1. Définition et exemples

> **Définition.** 
> Soit $(a,b) \in \mathbb{Z}^2$. Les entiers $a$ et $b$ sont dits **premiers entre eux** si et seulement si :
> - $a \land b = 1$
> - $\{d \in \mathbb{N}^*, d \mid a \text{ et } d \mid b\} = \{1\}$
> - $1$ est le seul diviseur positif commun à $a$ et $b$.

> **Exemple.** 
> Si $p$ et $q$ sont deux nombres premiers distincts ($p \neq q$), alors ils sont premiers entre eux car leurs diviseurs communs se réduisent à $\{1\}$.

> **Propriété.** 
> Soit $p$ un nombre premier et $a \in \mathbb{Z}^*$. Alors $p$ et $a$ sont premiers entre eux si et seulement si $p \nmid a$.

---

<!-- page 3 -->

> **Démonstration.**
> - **Sens $\implies$ :** Supposons $\text{PGCD}(p,a) = 1$. Alors $p \nmid a$, car sinon, par l'absurde, $\text{PGCD}(p,a) = p \neq 1$.
> - **Sens $\Leftarrow$ :** Supposons $p \nmid a$. Comme $p$ est premier et que $\text{PGCD}(p,a) \mid p$, on a $\text{PGCD}(p,a) \in \{1, p\}$. Or $\text{PGCD}(p,a) \neq p$ (car $p \nmid a$), donc $\text{PGCD}(p,a) = 1$.

### 2. Théorème de Bachet-Bézout

> **Théorème (Bézout, 1581-1638 / 1730-1783).** 
> Soit $(a,b) \in \mathbb{Z}^{*2}$. 
> $a$ et $b$ sont premiers entre eux $\iff \exists (u,v) \in \mathbb{Z}^2, \quad au + bv = 1$.

> **Démonstration.**
> - **Sens $\implies$ :** Si $a$ et $b$ sont premiers entre eux, le théorème de Bézout généralisé donne directement $au + bv = a \land b = 1$.
> - **Sens $\Leftarrow$ :** Si $au + bv = 1$, alors tout diviseur commun $d$ de $a$ et $b$ divise $1$, donc $a \land b = 1$.

### 3. Théorème de Gauss (1777-1855)

> **Théorème.** 
> Soit $(a,b,c) \in \mathbb{Z}^{*3}$ tel que $a \land b = 1$. Si $a \mid bc$, alors $a \mid c$.

> **Démonstration.** 
> Supposons $a \land b = 1$. Par Bézout, il existe $(u,v) \in \mathbb{Z}^2$ tel que $au + bv = 1$.
> En multipliant par $c$, on obtient $acu + bcv = c$. 
> Puisque $a$ divise $acu$ et $a$ divise $bcv$ (car $a \mid bc$), $a$ divise leur somme $acu + bcv = c$.

---

## IV. Application : Forme irréductible d'un rationnel non nul

Soit $r \in \mathbb{Q}^*$. Il existe un unique couple $(p,q) \in \mathbb{Z}^* \times \mathbb{N}^*$ tel que :
$$\begin{cases} 1) \ r = \frac{p}{q} \\ 2) \ p \land q = 1 \end{cases}$$
L'entier $p$ est le numérateur et $q$ le dénominateur de $r$.

> **Exemple.** 
> $-\frac{4}{6} = -\frac{2}{3}$ avec $-2 \in \mathbb{Z}^*$, $3 \in \mathbb{N}^*$ et $-2 \land 3 = 1$.

> **Démonstration (Existence).** 
> Soit $r = \frac{a}{b}$ avec $(a,b) \in \mathbb{Z}^{*2}$. Par la propriété utile, $a = (a \land b)a_1$ et $b = (a \land b)b_1$ avec $a_1 \land b_1 = 1$. Le couple $(p,q) = (a_1, b_1)$ (ou $(-a_1, -b_1)$) convient.

> **Unicité.** 
> Soient $(p,q)$ et $(p',q')$ dans $\mathbb{Z}^* \times \mathbb{N}^*$ tels que $\frac{p}{q} = \frac{p'}{q'}$ avec $p \land q = 1$ et $p' \land q' = 1$. 
> On a $pq' = p'q$. Ainsi $q' \mid pq'$, donc $q' \mid p'q$. Comme $q' \land p' = 1$, le théorème de Gauss donne $q' \mid q$. De même, $q \mid q'$. Étant des entiers naturels, $q = q'$, d'où $p = p'$.

### Méthode : Utilisation de la forme irréductible
Trouver les solutions rationnelles de l'équation $6x^3 + 23x^2 + 16x + 3 = 0$.

> **Analyse.** 
> Soit $r = \frac{p}{q}$ une solution sous forme irréductible. En remplaçant $x$ par $\frac{p}{q}$ et en multipliant par $q^3$, on obtient :
> $$6p^3 + 23p^2q + 16pq^2 + 3q^3 = 0$$
> Ce qui s'écrit sous les formes $p(6p^2 + 23pq + 16q^2) = -3q^3$ et $q(23p^2 + 16pq + 3q^3) = -6p^3$.
> Puisque $p \land q = 1$, le théorème de Gauss implique $p \mid -3$ et $q \mid -6$.
> Les candidats possibles pour $p$ divisent $-3$ et ceux pour $q$ divisent $-6$.

---

<!-- page 5 -->

Après test des valeurs possibles, on établit la synthèse :
> **Synthèse.** 
> Les solutions rationnelles sont $-\frac{1}{3}, -\frac{1}{2}$ et $-3$.

---

### 5. Diviseurs positifs d'un entier $n \ge 2$

> **Propriété.** 
> Soit $n = \prod_{i=1}^K p_i^{a_i}$ la décomposition en facteurs premiers d'un entier $n \ge 2$. 
> Les diviseurs positifs de $n$ sont tous les entiers de la forme $\prod_{i=1}^K p_i^{d_i}$ où $\forall i \in \llbracket 1, K \rrbracket, \; 0 \le d_i \le a_i$. 
> Le nombre total de diviseurs positifs de $n$ est égal à :
> $$\prod_{i=1}^K (a_i + 1)$$

> **Exemple.** 
> Pour $n = 840 = 2^3 \times 3^1 \times 5^1 \times 7^1$, les diviseurs sont les nombres $2^{d_1} 3^{d_2} 5^{d_3} 7^{d_4}$ avec $0 \le d_1 \le 3$ et $0 \le d_k \le 1$ pour $k \in \{2,3,4\}$. 
> Le nombre total de diviseurs est $(3+1)(1+1)(1+1)(1+1) = 4 \times 2 \times 2 \times 2 = 32$.


<!-- page 1 -->
> **Démonstration (Analyse).**
> Soit $d \in \mathbb{N}^*$ tel que $d \mid n = \prod_{i=1}^K p_i^{a_i}$.
> - Ou bien $d = 1$, et $d = \prod_{i=1}^K p_i^0$, ce qui convient.
> - Ou bien $d \ge 2$ : cherchons les diviseurs premiers de $d$.

Soit $p$ un nombre premier tel que $p \mid d$. Alors $p \mid \prod_{i=1}^K p_i^{a_i}$, donc $\exists i \in \llbracket 1 ; K \rrbracket$ tel que $p \mid p_i^{a_i} \implies p = p_i$.
Les diviseurs premiers de $d$ sont donc parmi $\{p_1, \dots, p_K\}$.
Par conséquent, $d = \prod_{i=1}^K p_i^{d_i}$ avec $d_i \ge 0 \quad \forall i \in \llbracket 1 ; K \rrbracket$.

> **Démonstration (Montrons que $d_i \le a_i$).**
> Par l'absurde, supposons qu'il existe $i \in \llbracket 1 ; K \rrbracket$ tel que $a_i < d_i$.
> Alors $\exists q \in \mathbb{Z}$ tel que $n = dq \iff \prod_{i=1}^K p_i^{a_i} = q \, p_j^{d_j} \prod_{\substack{i=1 \\ i \neq j}}^K p_i^{d_i}$.
> En simplifiant par $p_j^{a_j}$, on obtient une contradiction avec le fait que $p_j$ est premier et divise une puissance d'autres nombres premiers distincts.

> **Synthèse.**
> Soit $d = \prod_{i=1}^K p_i^{d_i}$ où $0 \le d_i \le a_i \quad \forall i \in \llbracket 1 ; K \rrbracket$.
> Alors $n = dq$ où $q = \prod_{i=1}^K p_i^{a_i - d_i}$ convient.

---

<!-- page 2 -->
> **Propriété.** Expression du PGCD et du PPCM à l'aide de la décomposition en facteurs premiers.
> Soient $a \ge 2$ et $b \ge 2$ des entiers naturels.
> On écrit leurs décompositions sur les mêmes facteurs premiers : $a = \prod_{i=1}^K p_i^{a_i}$ et $b = \prod_{i=1}^K p_i^{b_i}$.
> Alors :
> $$a \land b = \prod_{i=1}^K p_i^{\min(a_i, b_i)}$$
> $$a \lor b = \prod_{i=1}^K p_i^{\max(a_i, b_i)}$$

> **Démonstration.**
> Par la propriété précédente, les diviseurs communs positifs de $a$ et $b$ sont les $\prod_{i=1}^K p_i^{d_i}$ avec $0 \le d_i \le a_i$ et $0 \le d_i \le b_i$, c'est-à-dire $0 \le d_i \le \min(a_i, b_i)$.
> Le plus grand de ces diviseurs correspond au choix maximal de $d_i$, d'où $a \land b = \prod_{i=1}^K p_i^{\min(a_i, b_i)}$.
> Le PPCM s'obtient de même en prenant le maximum des exposants.

---

## Valuations $p$-adiques

> **Définition.** Soit $n \in \mathbb{N}^*$ et $p$ un nombre premier.
> On pose $E_p = \{k \in \mathbb{N} \mid p^k \mid n\}$. L'ensemble $E_p$ est non vide car $0 \in E_p$ et majoré par $n$.
> $E_p$ étant un sous-ensemble fini et non vide de $\mathbb{N}$, son maximum existe et est noté $v_p(n)$.

> **Remarque.** $v_p(1) = 0$ pour tout nombre premier $p$.

> **Propriété (Réécriture des résultats précédents).**
> Soit $n \ge 2$.
> $$d \mid n \iff \forall p \text{ premier}, \quad v_p(d) \le v_p(n)$$
> Soient $a \ge 2$ et $b \ge 2$.
> $$v_p(a \land b) = \min(v_p(a), v_p(b))$$
> $$v_p(a \lor b) = \max(v_p(a), v_p(b))$$

---

<!-- page 3 -->

## PGCD de plusieurs relatifs non nuls

### PGCD de trois relatifs non nuls

> **Définition.**
> Soient $a, b, c$ trois relatifs non nuls.
> Le plus grand commun diviseur de $a, b, c$, noté $\text{PGCD}(a, b, c)$ ou $a \wedge b \wedge c$, est $\max(\{d \in \mathbb{N}^*, d \mid a, d \mid b, d \mid c\})$.

> **Propriété (Associativité).**
> $$\forall (a, b, c) \in \mathbb{Z}^3, \quad (a \wedge b) \wedge c = a \wedge b \wedge c$$

> **Démonstration.**
> Soit $d$ un entier naturel non nul.
> 1. $(d \mid a, d \mid b, d \mid c) \iff (d \mid a \wedge b, d \mid c) \iff (d \mid (a \wedge b) \wedge c)$.
> Ainsi $a \wedge b \wedge c = (a \wedge b) \wedge c$.
> 2. $(d \mid a, d \mid b, d \mid c) \iff (d \mid a \text{ et } d \mid b \wedge c) \iff (d \mid a \wedge (b \wedge c))$.
> Ainsi $a \wedge b \wedge c = a \wedge (b \wedge c)$.

> **Méthode.** Calcul pratique du PGCD de trois relatifs non nuls en se ramenant au calcul du PGCD de deux relatifs non nuls.

> **Exemple.** $\text{PGCD}(6, 15, 12) = \text{PGCD}(\text{PGCD}(6, 15), 12) = \text{PGCD}(3, 12) = 3$.

> **Théorème (Relation de Bézout).**
> $$\forall (a, b, c) \in \mathbb{Z}^3, \quad \exists (u, v, w) \in \mathbb{Z}^3, \quad au + bv + cw = a \wedge b \wedge c$$

> **Démonstration.**
> Il existe deux relatifs $u$ et $v$ tels que $au + bv = a \wedge b$.
> Il existe deux relatifs $u_1$ et $v_1$ tels que $(a \wedge b)u_1 + c v_1 = (a \wedge b) \wedge c = a \wedge b \wedge c$.
> Ainsi : $(au + bv)u_1 + c v_1 = a \wedge b \wedge c \implies a(uu_1) + b(vu_1) + c v_1 = a \wedge b \wedge c$.
> Donc $u = uu_1$, $v = vu_1$ et $w = v_1$ conviennent.

---

### Généralisation à $n$ relatifs non nuls

> **Définition.**
> Soient $a_1, \dots, a_n$ des relatifs non nuls ($n \ge 3$).
> Le plus grand commun diviseur, noté $\text{PGCD}(a_1, \dots, a_n)$ ou $\bigwedge_{k=1}^n a_k$, est $\max(\{d \in \mathbb{N}^*, d \mid a_1, \dots, d \mid a_n\})$.

> **Remarque.** On peut calculer ce PGCD en groupant les relatifs non nuls $a_1, \dots, a_n$ comme on veut par associativité.

> **Théorème (Relation de Bézout généralisée).**
> $$\forall (a_1, \dots, a_n) \in (\mathbb{Z}^*)^n, \quad \exists (u_1, \dots, u_n) \in \mathbb{Z}^n, \quad \sum_{k=1}^n a_k u_k = \bigwedge_{k=1}^n a_k$$

---

### Relatifs non nuls premiers entre eux dans leur ensemble

> **Définition.**
> Soient $n \ge 3$ et $a_1, \dots, a_n$ des relatifs non nuls.
> $a_1, \dots, a_n$ sont premiers entre eux (dans leur ensemble) $\iff \text{PGCD}(a_1, \dots, a_n) = 1$.

> **Remarque.** Par associativité, si deux des $n$ relatifs non nuls sont premiers entre eux, alors les $n$ relatifs sont premiers entre eux dans leur ensemble.

> **Piège.** Si $n$ relatifs non nuls sont premiers entre eux dans leur ensemble, il n'existe pas toujours deux de ces relatifs premiers entre eux.

> **Exemple.** $\text{PGCD}(6, 10, 15) = \text{PGCD}(\text{PGCD}(6, 10), 15) = \text{PGCD}(2, 15) = 1$.
> MAIS $\text{PGCD}(6, 10) = 2 \neq 1$, $\text{PGCD}(10, 15) = 5 \neq 1$ et $\text{PGCD}(6, 15) = 3 \neq 1$.

---

<!-- page 4 -->
> **Exemple.** Deux nombres consécutifs sont premiers entre eux.
> *Démonstration* : Soit $n \in \mathbb{N}$, $(n+1) \wedge n = 1$.

## Petit théorème de Fermat (1601–1665)

> **Théorème.**
> Soit $p$ un nombre premier. Pour tout $n \in \mathbb{Z}$, on a :
> $$p \mid n^p - n \quad (\iff n^p \equiv n \pmod p)$$

> **Piège.** $p \in \mathbb{Z}, n \in \mathbb{Z}, p \mid n^p - n \not\Rightarrow p$ premier.

> **Démonstration.**
> **1er cas :** Montrer que $\forall n \in \mathbb{N}, \quad p \mid n^p - n$.
> - Montrer que $\forall k \in \llbracket 1 ; p - 1 \rrbracket, \quad p \mid \binom{p}{k}$.
> 
> *Méthode 1 :* 
> $\binom{p}{k} = \frac{p!}{(p-k)! k!} = p \frac{(p-1)!}{(p-k)! k!} \implies k! \binom{p}{k} = p \frac{(p-1)!}{(p-k)! (k-1)!}$.
> Comme $\frac{(p-1)!}{(p-k)! (k-1)!} \in \mathbb{N}$, $p \mid k! \binom{p}{k}$, donc $p \mid \binom{p}{k}$ (car $p$ premier ne divise pas $k!$ pour $k < p$).
> 
> *Méthode 2 :*
> $k \binom{p}{k} = p \binom{p-1}{k-1}$. Ainsi $p \mid k \binom{p}{k}$. Or $p \wedge k = 1$ pour $k < p$, donc $p \mid \binom{p}{k}$.

> **Récurrence :**
> Soit $n \in \mathbb{N}$, notons $P(n) = \text{"} n^p \equiv n \pmod p \text{"}$.
> - $P(0)$ est vraie car $0^p \equiv 0 \pmod p$.
> - Supposons $P(n)$ vraie pour un $n \in \mathbb{N}$, montrons $P(n+1)$ :
>   $$(n+1)^p = \sum_{k=0}^p \binom{p}{k} n^k = n^p + \sum_{k=1}^{p-1} \binom{p}{k} n^k + 1$$
>   Modulo $p$, tous les coefficients binomiaux intermédiaires sont divisibles par $p$.
>   Donc $(n+1)^p \equiv n^p + 1 \equiv n + 1 \pmod p$ (par hypothèse de récurrence).
>   Le théorème est ainsi démontré.
