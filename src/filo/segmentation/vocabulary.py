"""A–E feature vocabulary; mutually exclusive B is derived from cached word steps."""

import re

# Exclude request lexicons from the analytical features only. Preserve raw annotations.
REQUEST_FEATURES = frozenset({"raw_task", "raw_first_task", "raw_instruction", "cnt_polite"})


POS13 = {p: [p] for p in "noun verb infn grnd advb pron numr prep conj prcl intj".split()}
POS13.update(participle=["prtf", "prts"], adjective=["adjf", "adjs"])
CASES = "nomn gent datv accs ablt loct".split()
B_NAMES = (
    "impr indc_pres_futr indc_past cond infn_root infn_dep".split()
    + ["noun_" + c for c in CASES]
    + ["pron_" + c for c in ("1p", "2p", "3p", "other")]
    + "adj_full adj_short_comp prtf_actv prtf_pssv prts grnd advb numr prep conj prcl intj other_ru".split()
)
STRUCTURAL = "has_code_block"
TECH = re.compile("```|~~~|Traceback \\(most recent|\\b\\w*(?:Error|Exception):|[│]|──", re.I)
TOKEN = re.compile("[^\\W_]+(?:[-'][^\\W_]+)*", re.U)
RU = re.compile("[а-яё]", re.I)


def has_code_block(raw):
    if TECH.search(raw):
        return 1
    run = 0
    for word in TOKEN.findall(raw):
        run = 0 if RU.search(word) else run + 1
        if run >= 10:
            return 1
    return 0


def b_category(coordinates):
    """One and only one category for each Russian word, including unsupported forms."""
    c = set(coordinates)
    if "ru_words" not in c:
        return None
    if "cnt_pos_verb" in c:
        for name, flag in [("cond", "cond"), ("impr", "impr"), ("indc_past", "past")]:
            if "cnt_verb_" + flag in c:
                return name
        if c & {"cnt_verb_pres", "cnt_verb_futr"}:
            return "indc_pres_futr"
    if "cnt_pos_infn" in c:
        return "infn_root" if "cnt_infn_root" in c else "infn_dep"
    if "cnt_pos_noun" in c:
        for case in CASES:
            if "cnt_noun_" + case in c:
                return "noun_" + case
    if "cnt_pos_pron" in c:
        for person in ("1p", "2p", "3p"):
            if "cnt_pron_" + person in c or (person == "2p" and c & {"cnt_pron_2p_ty", "cnt_pron_2p_vy"}):
                return "pron_" + person
        return "pron_other"
    if "cnt_pos_adjf" in c:
        return "adj_full"
    if c & {"cnt_pos_adjs", "cnt_pos_comp"}:
        return "adj_short_comp"
    if "cnt_pos_prtf" in c:
        for voice in ("actv", "pssv"):
            if "cnt_prtf_" + voice in c:
                return "prtf_" + voice
    for group in "prts grnd advb numr prep conj prcl intj".split():
        if "cnt_pos_" + group in c:
            return group
    return "other_ru"
