"""Find repeated passages by sampling word shingles independently of their position."""


def prepare_neighbors(db):
    # Bottom-k hashes of word shingles are stable when the inserted payload moves.
    # Bound tokenization cost on long attachments, keeping both sides of the input.
    db.sql(r"""create or replace temp table sketches as
        with documents as (
            select record_id,dialog_id,source_release,length(projection) as size,
                   payload as body_hash,
                   regexp_extract_all(case when length(projection)>2400 then
                        left(projection,1200)||' '||right(projection,1200) else projection end,
                        '[\p{L}\p{N}]+') as words
            from edges where length(projection)>=64),
        shingles as (select * exclude(words), list_slice(list_sort(list_distinct(
            list_transform(range(1,len(words)-3), i -> hash(list_slice(words,i,i+4)))
        )),1,8) sketch from documents where len(words)>=12)
        select * from shingles where len(sketch)>=4""")
    # Split into four bands. All members of a band share two five-word shingles.
    # Compare complete sketches with distinct chat representatives for that band.
    db.sql("""create or replace temp table bands as
        select record_id,dialog_id,source_release,body_hash,sketch,size,band,
               hash(sketch[band],sketch[band+1]) signature
        from sketches,unnest([1,3,5,7]) b(band) where len(sketch)>band""")
    db.sql("""create or replace temp table neighbors as
        with reps as (select distinct on (source_release,band,signature,dialog_id)
                 source_release,band,signature,dialog_id,body_hash,sketch,size
            from bands order by source_release,band,signature,dialog_id,record_id),
        indexed as (select * from reps window w as (partition by source_release,band,signature)
             qualify count(*) over w>=2 and row_number() over(w order by hash(dialog_id),dialog_id)<=8),
        links as (select distinct a.record_id,b.dialog_id,
              len(list_intersect(a.sketch,b.sketch))::double/greatest(len(a.sketch),len(b.sketch)) as similarity
            from bands a join indexed b using(source_release,band,signature)
            where a.dialog_id<>b.dialog_id and a.body_hash<>b.body_hash
              and least(a.size,b.size)>=0.5*greatest(a.size,b.size))
        select record_id,countif(similarity>=0.625) as near_5,
               countif(similarity>=0.75) as near_6, countif(similarity>=0.875) as near_7
        from (select record_id,dialog_id,max(similarity) similarity from links group by 1,2)
        group by 1""")
    # Each qualifying anchor must match at least half of ALL original turns.
    db.sql("""create or replace temp table loops as with hits as (
        select a.record_id anchor,b.record_id peer,a.dialog_id from sketches a join sketches b
          using(source_release,dialog_id) where least(a.size,b.size)>=200
          and least(a.size,b.size)>=0.8*greatest(a.size,b.size)
          and len(list_intersect(a.sketch,b.sketch))>=0.875*greatest(len(a.sketch),len(b.sketch))),
        centers as (select anchor from hits join turns t on t.record_id=anchor
          group by anchor,t.dialog_total_turns having count(*)>=greatest(2,t.dialog_total_turns*.5))
        select distinct peer record_id from hits semi join centers using(anchor)
        union select record_id from (select b.record_id,t.dialog_total_turns,
            count(*) over(partition by b.source_release,b.dialog_id,b.body) identical
            from bodies b join turns t using(record_id) where length(body)>=200)
        where identical>=greatest(2,dialog_total_turns*.5)""")
