"""Render the full-corpus research readout from the published audit tables."""

STYLES = {
    "ref_business": "деловой",
    "ref_spoken": "разговорный",
    "ref_fiction": "художественный",
    "ref_science": "научный",
    "ref_journalism": "публицистический",
}
FEATURES = {
    "cnt_pron_2p": "местоимения второго лица",
    "cnt_qmark": "вопросительные знаки",
    "cnt_verb_impr": "императивы",
    "cnt_pos_pron": "местоимения",
    "cnt_pos_conj": "союзы",
    "cnt_noun_nomn": "существительные в именительном падеже",
    "cnt_pron_1p": "местоимения первого лица",
    "cnt_pos_noun": "существительные",
    "cnt_verb_impr_sing": "глаголы в повелительном наклонении, ед. ч.",
    "cnt_verb_actv": "действительный залог",
    "cnt_pos_prep": "предлоги",
    "cnt_pos_advb": "наречия",
    "cnt_pos_intj": "междометия",
    "cnt_pos_verb": "глаголы в личной форме",
}


FEATURES.update(
    cnt_verb_2p="глаголы второго лица",
    cnt_pron_interrog="вопросительные местоимения",
    cnt_verb_sing="глаголы ед. числа",
    cnt_verb_plur="глаголы мн. числа",
    cnt_infn_root="корневой инфинитив",
    cnt_verb_indc="изъявительное наклонение",
    cnt_pron_sing="местоимения ед. числа",
    cnt_pos_adjf="полные прилагательные",
    cnt_pos_infn="инфинитивы",
)

FEATURES.update(
    cnt_pos_adjs="краткие прилагательные", cnt_pos_prtf="полные причастия", cnt_pos_prts="краткие причастия"
)
FEATURES.update(
    cnt_pos_prcl="частицы",
    cnt_pos_numr="числительные",
    cnt_pos_grnd="деепричастия",
    cnt_pos_participle="причастия",
    cnt_pos_adjective="прилагательные",
    cnt_prcl_neg="отрицательные частицы",
)
FEATURES.update(
    cnt_verb_tran="переходные глаголы",
    cnt_adj_rel="относительные прилагательные",
    has_code_block="признак блока кода",
    cnt_adj_gent="прилагательные в род. падеже",
)


def _grammar_labels():
    from filo.segmentation.morphology import ALL_COUNTS

    names = dict(
        adj="прилагательные",
        noun="существительные",
        prtf="причастия",
        verb="глаголы",
        pron="местоимения",
        grnd="деепричастия",
        impr="императивы",
        infn="инфинитивы",
        advb="наречия",
        prcl="частицы",
    )
    attrs = dict(
        nomn="им. п.",
        gent="род. п.",
        datv="дат. п.",
        accs="вин. п.",
        ablt="тв. п.",
        loct="предл. п.",
        sing="ед. ч.",
        plur="мн. ч.",
        masc="м. р.",
        femn="ж. р.",
        neut="ср. р.",
        actv="действ. залог",
        pssv="страд. залог",
        perf="сов. вид",
        impf="несов. вид",
        pres="наст. вр.",
        past="прош. вр.",
        futr="буд. вр.",
        tran="переходные",
        intr="непереходные",
        refl="возвратные",
        all="все",
        anim="одуш.",
        inan="неодуш.",
        proper="собственные",
        verbal="отглагольные",
        poss="притяж.",
        conj1="I спряжение",
        conj2="II спряжение",
        mixed="разноспрягаемые",
        cond="условные",
        supr="превосх. степень",
        comp="сравн. степень",
        qual="качественные",
        neg="отриц.",
        demonstr="указательные",
        indef="неопределённые",
        impr_plur="императивы мн. ч.",
        dep="зависимые",
        xcomp="открытое дополнение",
        li="«ли»",
        by="«бы»",
        pos="положит. степень",
        cmp="сравн. степень",
        sup="превосх. степень",
        unspecified="без степени",
    )
    attrs.update({"1p": "1-е лицо", "3p": "3-е лицо", "2p_ty": "«ты»", "2p_vy": "«вы»"})
    for k in ALL_COUNTS:
        if k.startswith("cnt_"):
            _, category, attr = k.split("_", 2) if k.count("_") > 1 else ("", "", "")
            if category in names and attr in attrs:
                FEATURES.setdefault(k, names[category] + " · " + attrs[attr])
    FEATURES.update(
        cnt_pos_comp="компаративы",
        cnt_pos_pred="предикативы",
        cnt_pos_other="другие части речи",
        cnt_excl="восклицательные знаки",
        cnt_polite="маркеры вежливости",
        number_token="числа",
        cnt_gerunds_all="деепричастия · все",
        cnt_nouns_all="существительные · все",
        cnt_verbs_all="глаголы с инфинитивами",
        cnt_participles_all="причастия · все",
        cnt_adj_all="прилагательные с компаративами",
        cnt_verb_impr_sing="императивы ед. числа",
    )


_grammar_labels()
FEATURES.update(
    cnt_noun_inan="неодушевлённые существительные",
    cnt_noun_gent="существительные в родительном падеже",
    cnt_verb_impr="глаголы в повелительном наклонении",
    cnt_verb_impr_sing="повелительное наклонение в единственном числе",
    cnt_prcl_neg="отрицательные частицы «не» и «ни»",
    cnt_pos_prcl="все частицы",
    cnt_polite="формулы вежливости",
    cnt_pos_comp="сравнительная степень",
    cnt_pos_intj="междометия",
)


SURFACE = dict(
    raw_instruction="слова задания в первом окне",
    raw_length="длина сообщения",
    raw_position="положение окна",
    raw_task="слова просьбы или вопроса",
    raw_question="вопросительный знак",
    raw_after_colon="окно после первого двоеточия",
    raw_latin="латинские буквы",
    raw_digits="цифры",
    raw_newlines="переносы строк",
    raw_quotes="кавычки",
    raw_punctuation="знаки и символы",
    raw_upper="заглавные буквы",
    raw_mean_word="средняя длина слова",
    raw_person="личные местоимения",
    raw_first_task="маркеры задания в первом окне",
    raw_colon="двоеточие",
)
