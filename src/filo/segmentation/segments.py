"""SQL views over half-open source intervals, without storing another copy of text."""


def install(db):
    db.execute("""create or replace view s03_segmentation.segments as
        with bio as (select b.message_id,b.context_spans spans,length(m.text_raw)::integer chars
        from s02_cleaning.bio b join s02_cleaning.messages m using(message_id)), pieces as (
         select message_id,spans[i][1] a,spans[i][2] b,'context' AS role from bio,unnest(range(1,len(spans)+1)) n(i)
         union all select message_id,case when i=0 then 0 else spans[i][2] end a,
             case when i=len(spans) then chars else spans[i+1][1] end b,'user' AS role from bio,unnest(range(0,len(spans)+1)) n(i))
        select message_id,'bio' AS method,row_number() over(partition by message_id order by a) ordinal,a char_start,b char_end,role from pieces where a<b
        union all select message_id,'agent',ordinal,char_start,char_end,role from s04_annotation.agent_spans
        union all select m.message_id,'human',s.ordinal,s.char_start,s.char_end,s.role from s04_annotation.human_spans s
           join s02_cleaning.messages m using(record_id)""")
    for view, role in [("human_prompts", "user"), ("human_contexts", "context")]:
        db.execute(f"""create or replace view s04_annotation.{view} as select s.record_id,s.ordinal,s.char_start,s.char_end,
            substr(m.text_raw,s.char_start+1,s.char_end-s.char_start) as text from s04_annotation.human_spans s
            join s02_cleaning.messages m using(record_id) where s.role='{role}'""")
    db.execute("""create or replace view s03_segmentation.flags as
        select m.message_id,m.eligible,m.is_greeting,(m.dialog_total_turns=1 and m.is_greeting) single_greeting,
        case when b.message_id is not null then not exists(select 1 from s03_segmentation.segments s
           where s.message_id=m.message_id and s.method='bio' and s.role='user'
           and regexp_matches(substr(m.text_raw,s.char_start+1,s.char_end-s.char_start),'[^[:space:]]')) end bio_no_speech,
        a.cleaning_error agent_cleaning_error,h.cleaning_error human_cleaning_error
        from s02_cleaning.messages m left join s02_cleaning.bio b using(message_id)
        left join s04_annotation.agent a using(message_id) left join s04_annotation.human_messages h using(record_id)""")
