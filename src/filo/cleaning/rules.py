"""Corpus-level hybrid-2-exams rules, carried over from the verified working copy."""

import warnings

from filo.progress import Bar
from filo.runtime import workers

from .cluster_filter import apply_reviewed_clusters
from .density import discover
from .neighbors import prepare_neighbors
from .template_forms import CLEANING_CONFIG, KNOWN_RELEASES
from .text_forms import classify_batch, init_model


def prepare_edges(db):
    # Preserve actual payloads for copy counts; use a separate search projection for frames.
    db.sql(r"""create or replace temp table bodies as select record_id,dialog_id,source_release,
        trim(regexp_replace(lower(text_raw),'\s+',' ','g')) body from turns""")
    db.sql(r"""create or replace temp table edges as
        with normalized as (select *,regexp_replace(regexp_replace(body,'https?://[^\s<>]+','<url>','g'),
              '[0-9]+','<num>','g') projection from bodies)
        select record_id,source_release,dialog_id,
            case when length(body)>=72 then left(body,72) end head,
            case when length(body)>=96 then right(body,96) end tail,
            nullif(regexp_extract(body, '^([^"«“:]{27,95})["«“:]',1),'') slot,
            hash(body) payload,projection
        from normalized where length(body)>=28""")


def frame_counts(db):
    return db.sql("""with signatures as (unpivot edges on head,tail,slot into name side value edge)
        select source_release,side,edge,count(*) frequency,count(distinct dialog_id) dialogs,
               count(distinct payload) variants from signatures
        group by all having frequency>=4 order by 1,2,3""").df()


def flag_frames(db, edges, min_dialogs=10, counts=True, reviewed=False):
    db.register("match_edges", edges)
    for name in ("reviewed_frames", "mixed_frames"):
        db.register(name, db.read_csv(str(CLEANING_CONFIG / (name + ".tsv")), delimiter="\t", header=True))
    db.execute(
        r"""create or replace temp table flagged as
        with frames as (select * from topics where dialogs>=? and
            (topic>=0 or (? and variants>=4)) and
            (side<>'tail' or frequency>=20) and
            (side<>'slot' or regexp_matches(replace(replace(edge,'<num>',''),'<url>',''),'json|html|\{[^}]*\}|<[a-z/][^>]*>|system:') or (dialogs>=50 and variants>=20))),
        candidates as (select e.record_id, f.description,false approved from
            (unpivot match_edges on head,tail,slot into name side value edge) e
            join frames f using(source_release,side,edge)
            where not exists(select 1 from mixed_frames m where m.source_release=e.source_release
                and m.side=e.side and starts_with(e.edge,m.edge))
            union all select t.record_id,r.edge,true approved from reviewed_frames r join turns t using(source_release)
            where ? and (case when r.side='passage' then contains(lower(left(t.text_raw,600)),r.edge)
                    else starts_with(lower(trim(t.text_raw)),trim(r.edge)) end))
        select record_id,min(nullif(description,'')) description,bool_or(approved) approved from candidates group by record_id""",
        [min_dialogs, counts, reviewed],
    )


def prepare_forms(db, model):
    """Распознаём форму, язык и шаблон за один проход по текстам."""
    from collections import deque
    from concurrent.futures import ProcessPoolExecutor
    from multiprocessing import get_context

    import pyarrow as pa

    schema = pa.schema(
        [
            (key, pa.string())
            for key in (
                "record_id",
                "form_kind",
                "form_rule",
                "payload_form",
                "template_kind",
                "turn_lang_status",
            )
        ]
    )

    bar = Bar(
        "Очистка · язык и форма сообщения", db.sql("select count(*) from turns").fetchone()[0], "сообщений"
    )

    def batches():
        def completed(job):
            rows = job.result()
            bar.advance(len(rows))
            return pa.RecordBatch.from_arrays(
                [pa.array(v, type=pa.string()) for v in zip(*rows)], schema=schema
            )

        jobs = deque()
        count = workers(580)
        cursor = db.execute("select record_id,source_release,text_raw from turns")
        with ProcessPoolExecutor(
            count, mp_context=get_context("spawn"), initializer=init_model, initargs=(model,)
        ) as pool:
            while rows := cursor.fetchmany(512):
                jobs.append(pool.submit(classify_batch, rows))
                if len(jobs) >= 2 * count:
                    yield completed(jobs.popleft())
            for job in jobs:
                yield completed(job)

    db.register("forms", pa.Table.from_batches(batches(), schema=schema))
    db.sql("""create or replace temp table classified as
        select t.dialog_id,t.source_release,t.turn_index,t.dialog_total_turns,f.*
        from turns t join forms f using(record_id)""")
    db.unregister("forms")
    db.sql("""create or replace temp table copies as
        select source_release,body,count(distinct dialog_id) n from bodies where length(body)>=50
        group by all having n>=case when length(body)>=500 then 4 else 50 end""")

    # Exact raw spelling, including punctuation and whitespace. Count only single-turn chats.
    db.sql("""create or replace temp table short_repeats as with repeated as (
        select record_id, min(record_id) over w representative_id, count(*) over w repeat_count
        from turns where dialog_total_turns=1 and length(text_raw) between 20 and 499
        window w as (partition by source_release,text_raw))
        select * from repeated where repeat_count>=50""")


def screen(db, model=None):
    releases = {release for (release,) in db.sql("select distinct source_release from turns").fetchall()}
    unknown = releases - KNOWN_RELEASES
    if unknown:
        warnings.warn(f"No reviewed template families for {sorted(unknown)}", stacklevel=2)
    stages = Bar("Очистка · поиск повторов", 5, "этапов")
    prepare_edges(db)
    topics = discover(frame_counts(db))
    db.register("topics", topics)
    flag_frames(db, db.table("edges"), reviewed=True)
    stages.advance(detail="Разбор форм")
    prepare_forms(db, model)
    stages.advance(detail="Поиск похожих текстов")
    prepare_neighbors(db)
    db.execute("drop table bands; drop table sketches; drop table edges")
    stages.advance(detail="Кластеризация")
    apply_reviewed_clusters(db, CLEANING_CONFIG / "reviewed_clusters.tsv")
    stages.advance(detail="Применение правил")
    resolve_decisions(db)
    stages.advance()
    return topics


def prepare_cluster_approvals(db, cfg):
    db.register("approved_memberships", db.read_csv(str(cfg), delimiter="\t", header=True))
    db.sql("""create or replace temp table cluster_approvals as with memberships as (
        select source_release,k1024,sha256(to_json(list(dialog_id order by dialog_id))) membership_key
        from cluster_evidence group by all)
        select source_release,k1024,family,membership_key from memberships
        join approved_memberships using(source_release,membership_key)""")


def resolve_decisions(db):
    prepare_cluster_approvals(db, CLEANING_CONFIG / "reviewed_memberships.tsv")
    db.register(
        "pinned_members",
        db.read_csv(str(CLEANING_CONFIG / "approved_dialogs.tsv"), delimiter="\t", header=True),
    )
    db.execute("""create or replace temp table pinned_approvals as with observed as (
        select t.source_release,t.dialog_id,sha256(to_json(list(sha256(t.text_raw) order by t.turn_index))) texts_hash,
            bool_or(c.form_kind in ('catalog','service_log','transcript','image_command','game_wrapper')) seed
        from turns t semi join pinned_members p using(source_release,dialog_id)
        join classified c using(record_id) group by 1,2), matching as (
        select p.*,o.seed,o.texts_hash=p.texts_hash verified from pinned_members p left join observed o using(source_release,dialog_id)),
        verified_groups as (select source_release,membership_key,family from matching group by all
            having countif(verified)=count(*) and sha256(to_json(list(dialog_id order by dialog_id)))=membership_key
               and countif(seed)>=3 and countif(seed)>=.8*count(*))
        select m.* from matching m semi join verified_groups using(source_release,membership_key,family)""")
    db.sql("""create or replace temp table candidates as with families as (
        select sig.record_id,sig.family,coalesce(p.membership_key,a.membership_key) membership_key, p.membership_key is not null pinned from signatures sig
        join classified cls using(record_id) join cluster_evidence ce using(source_release,dialog_id)
        left join cluster_approvals a on a.source_release=ce.source_release and a.k1024=ce.k1024 and a.family=sig.family
        left join pinned_approvals p on p.source_release=cls.source_release and p.dialog_id=cls.dialog_id and p.family=sig.family
        qualify row_number() over(partition by sig.record_id order by coalesce(p.membership_key,a.membership_key) nulls last,sig.family)=1)
        select c.*, s.membership_key approved_membership, sr.record_id is not null is_short_repeat, sr.representative_id,
        coalesce(sr.repeat_count,0) repeat_count, coalesce(s.family,'') as family,e.cluster_key,(e.qualified or coalesce(s.pinned,false)) qualified,e.seeds,e.members,
        coalesce(k.n,0) copies,coalesce(n.near_6,0) neighbors,
        loops.record_id is not null repeating, f.record_id is not null matched_frame,
        coalesce(f.approved,false) approved_frame,coalesce(f.description,'') topic
        from classified c join bodies b using(record_id,source_release,dialog_id)
        join cluster_evidence e using(source_release,dialog_id)

        left join families s using(record_id)
        left join flagged f using(record_id)
        left join copies k using(source_release,body) left join neighbors n using(record_id)
         left join short_repeats sr using(record_id)
        left join loops using(record_id)""")
    apply_turn_rules(db)


def apply_turn_rules(db):
    db.sql("""create or replace temp table decisions as with reasons as (select *,
        case when form_kind='embedded_task' and payload_form='greeting' and dialog_total_turns=1 then 'greeting'
             when form_kind='embedded_task' and payload_form in ('technical_review','transcript','service_log')
                  then payload_form
             when form_kind='embedded_task' and turn_lang_status='ru_interior' then 'mixed_language_review'
             when form_kind='embedded_task' and turn_lang_status='non_ru' then 'language_review'
             when form_kind='embedded_task' then form_kind
             when template_kind='movie_seo' then 'movie_seo'
             when template_kind='catalog_keywords' then 'catalog'
             when template_kind in ('device_slot','product_card','review_example') then 'template_with_user_slot'
             when form_kind='technical_markup_review' then
                  case when approved_frame then 'reviewed_frame' else 'mixed_review' end
             when form_kind<>'' then form_kind
             when approved_frame then 'reviewed_frame'
             when approved_membership is not null and qualified then 'reviewed_cluster_family'
             when turn_lang_status='ru_interior' then 'mixed_language_review'
             when turn_lang_status='non_ru' then 'language_review'
             when family<>'' and qualified then 'cluster_family_review'
             when repeating then 'loop_review'
             when matched_frame and neighbors>=2 then 'density_neighbors'
             when matched_frame then 'density_review'
             when copies>0 and not is_short_repeat then 'duplicate_review'
             when neighbors>=2 then 'neighbor_review'
             else 'authored_candidate' end reason_before_repeat from candidates),
        deduplicated as (select *,case when reason_before_repeat='authored_candidate'
            and is_short_repeat and record_id<>representative_id then 'short_repeat'
            else reason_before_repeat end turn_reason from reasons),
        resolved as (select *,case when turn_reason='greeting' and dialog_total_turns=1 then 'drop'
             when turn_reason in ('authored_candidate','greeting') then 'keep'
             when turn_reason in ('empty','exam_sheet','transcript','service_log','catalog','image_command','game_wrapper',
                                  'reviewed_frame','technical_review','material_review','reviewed_cluster_family','movie_seo') then 'drop'
             else 'review' end turn_status from deduplicated)
        select record_id,turn_status,turn_reason,turn_reason='greeting' is_greeting from resolved""")
