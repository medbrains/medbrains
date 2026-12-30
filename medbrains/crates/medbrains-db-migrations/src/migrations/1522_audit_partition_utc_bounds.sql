-- ====================================================================
-- Migration: 1522_audit_partition_utc_bounds.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Fixes #5966: anchor `ensure_partitions()` and `partition_table_monthly()`
-- bounds to UTC (`00:00:00+00`) for `timestamptz` keys, replace swallowed
-- `invalid_object_definition` with an explicit range check, and retire both
-- baseline (`_YYYY_MM`) and generated (`_pYYYYMM`) partitions by upper bound.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.ensure_partitions() RETURNS void
    LANGUAGE plpgsql
    AS $_$
DECLARE
    cfg           record;
    parent_oid    oid;
    is_parent     boolean;
    key_type      text;
    is_tz         boolean;
    step          interval;
    name_fmt      text;
    base          date;
    p_start       date;
    p_end         date;
    start_ts      timestamptz;
    end_ts        timestamptz;
    from_lit      text;
    to_lit        text;
    child         text;
    already_made  boolean;
    i             integer;
    cutoff        date;
    cutoff_ts     timestamptz;
    child_rec     record;
    bounds        text[];
BEGIN
    FOR cfg IN SELECT * FROM partition_config LOOP
        SELECT c.oid, (c.relkind = 'p')
          INTO parent_oid, is_parent
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relname = cfg.table_name AND n.nspname = 'public';
        IF is_parent IS NOT TRUE THEN
            CONTINUE;
        END IF;

        SELECT format_type(a.atttypid, a.atttypmod)
          INTO key_type
          FROM pg_partitioned_table pt
          JOIN pg_attribute a
            ON a.attrelid = pt.partrelid
           AND a.attnum = pt.partattrs[0]
         WHERE pt.partrelid = parent_oid;
        is_tz := (key_type = 'timestamp with time zone');

        IF cfg.partition_interval = 'year' THEN
            step := interval '1 year';
            name_fmt := 'YYYY';
            base := date_trunc('year', now() AT TIME ZONE 'UTC')::date;
        ELSE
            step := interval '1 month';
            name_fmt := 'YYYYMM';
            base := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
        END IF;

        -- Current + premake future partitions. Skip only when an existing child
        -- already has the exact [p_start, p_end) range; never swallow real overlaps.
        FOR i IN 0 .. cfg.premake LOOP
            p_start := (base + (step * i))::date;
            p_end   := (p_start + step)::date;
            child   := format('%s_p%s', cfg.table_name, to_char(p_start, name_fmt));

            IF is_tz THEN
                start_ts := p_start::timestamp AT TIME ZONE 'UTC';
                end_ts   := p_end::timestamp AT TIME ZONE 'UTC';
                from_lit := to_char(p_start, 'YYYY-MM-DD') || ' 00:00:00+00';
                to_lit   := to_char(p_end, 'YYYY-MM-DD') || ' 00:00:00+00';

                SELECT EXISTS (
                    SELECT 1 FROM pg_inherits inh JOIN pg_class c ON c.oid = inh.inhrelid
                    CROSS JOIN LATERAL regexp_match(pg_get_expr(c.relpartbound, c.oid), $re$FROM \('([^']+)'\) TO \('([^']+)'\)$re$) AS m
                    WHERE inh.inhparent = parent_oid AND m IS NOT NULL AND m[1]::timestamptz = start_ts AND m[2]::timestamptz = end_ts
                ) INTO already_made;
            ELSE
                from_lit := to_char(p_start, 'YYYY-MM-DD');
                to_lit   := to_char(p_end, 'YYYY-MM-DD');
                SELECT EXISTS (
                    SELECT 1 FROM pg_inherits inh JOIN pg_class c ON c.oid = inh.inhrelid
                    CROSS JOIN LATERAL regexp_match(pg_get_expr(c.relpartbound, c.oid), $re$FROM \('([^']+)'\) TO \('([^']+)'\)$re$) AS m
                    WHERE inh.inhparent = parent_oid AND m IS NOT NULL AND m[1]::date = p_start AND m[2]::date = p_end
                ) INTO already_made;
            END IF;

            IF already_made THEN
                CONTINUE;
            END IF;

            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
                child, cfg.table_name, from_lit, to_lit
            );
        END LOOP;

        -- DEFAULT safety net so an insert never fails for an un-created range,
        -- unless the table already has one (audit_log's is its legacy archive).
        IF (SELECT partdefid FROM pg_partitioned_table WHERE partrelid = parent_oid) = 0 THEN
            EXECUTE format('CREATE TABLE %I PARTITION OF %I DEFAULT',
                           cfg.table_name || '_default', cfg.table_name);
        END IF;

        -- Retire partitions whose upper bound is at or before the UTC retention cutoff,
        -- covering both baseline (_YYYY_MM) and auto-created (_pYYYYMM) child tables.
        IF cfg.retention_months IS NOT NULL THEN
            cutoff := (date_trunc('month', now() AT TIME ZONE 'UTC')::date
                       - make_interval(months => cfg.retention_months))::date;
            cutoff_ts := cutoff::timestamp AT TIME ZONE 'UTC';

            FOR child_rec IN
                SELECT c.relname, pg_get_expr(c.relpartbound, c.oid) AS bound_expr
                  FROM pg_inherits inh
                  JOIN pg_class c ON c.oid = inh.inhrelid
                 WHERE inh.inhparent = parent_oid
            LOOP
                bounds := regexp_match(
                    child_rec.bound_expr,
                    $re$FROM \('([^']+)'\) TO \('([^']+)'\)$re$
                );
                IF bounds IS NULL THEN
                    CONTINUE; -- DEFAULT partition
                END IF;

                IF (is_tz AND bounds[2]::timestamptz <= cutoff_ts)
                   OR (NOT is_tz AND bounds[2]::date <= cutoff) THEN
                    IF cfg.retention_action = 'drop' THEN
                        EXECUTE format('DROP TABLE IF EXISTS %I', child_rec.relname);
                    ELSE
                        EXECUTE format('ALTER TABLE %I DETACH PARTITION %I',
                                       cfg.table_name, child_rec.relname);
                    END IF;
                END IF;
            END LOOP;
        END IF;
    END LOOP;
END;
$_$;

CREATE OR REPLACE FUNCTION public.partition_table_monthly(p_table text, p_column text)
    RETURNS text
    LANGUAGE plpgsql
    AS $_$
DECLARE
    old          text := p_table || '_unpartitioned';
    index_defs   text[];
    policy_defs  text[];
    trigger_defs text[];
    grants       text[];
    rls          boolean;
    force_rls    boolean;
    tbl_comment  text;
    col_type     text;
    is_tz        boolean;
    r            record;
    month        date;
    last_month   date;
    from_lit     text;
    to_lit       text;
    n_old        bigint;
    n_new        bigint;
    stmt         text;
BEGIN
    IF to_regclass(p_table) IS NULL THEN
        RAISE EXCEPTION 'partition_table_monthly: no table %', p_table;
    END IF;
    IF (SELECT relkind FROM pg_class WHERE oid = to_regclass(p_table)) = 'p' THEN
        RETURN p_table || ': already partitioned';
    END IF;
    EXECUTE format('LOCK TABLE %I IN ACCESS EXCLUSIVE MODE', p_table);

    SELECT format_type(a.atttypid, a.atttypmod)
      INTO col_type
      FROM pg_attribute a
     WHERE a.attrelid = to_regclass(p_table)
       AND a.attname = p_column
       AND NOT a.attisdropped;
    is_tz := (col_type = 'timestamp with time zone');

    SELECT array_agg(pg_get_indexdef(i.indexrelid)) INTO index_defs
      FROM pg_index i WHERE i.indrelid = to_regclass(p_table) AND NOT i.indisprimary;
    SELECT array_agg(format('CREATE POLICY %I ON %I AS %s FOR %s TO %s%s%s',
                            policyname, p_table, permissive, cmd, array_to_string(roles, ', '),
                            CASE WHEN qual IS NULL THEN '' ELSE ' USING (' || qual || ')' END,
                            CASE WHEN with_check IS NULL THEN '' ELSE ' WITH CHECK (' || with_check || ')' END))
      INTO policy_defs FROM pg_policies WHERE schemaname = 'public' AND tablename = p_table;
    SELECT array_agg(pg_get_triggerdef(t.oid)) INTO trigger_defs
      FROM pg_trigger t WHERE t.tgrelid = to_regclass(p_table) AND NOT t.tgisinternal;
    SELECT array_agg(format('GRANT %s ON %I TO %I', a.privilege_type, p_table, pg_get_userbyid(a.grantee)))
      INTO grants
      FROM pg_class c, aclexplode(c.relacl) a
     WHERE c.oid = to_regclass(p_table) AND a.grantee <> c.relowner AND a.grantee <> 0;
    SELECT relrowsecurity, relforcerowsecurity INTO rls, force_rls FROM pg_class WHERE oid = to_regclass(p_table);
    tbl_comment := obj_description(to_regclass(p_table), 'pg_class');

    EXECUTE format('ALTER TABLE %I RENAME TO %I', p_table, old);
    FOR r IN SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
              WHERE i.indrelid = to_regclass(old) LOOP
        EXECUTE format('ALTER INDEX %I RENAME TO %I', r.relname, left(r.relname, 55) || '_unpart');
    END LOOP;

    EXECUTE format('CREATE TABLE %I (LIKE %I INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING GENERATED '
                   'INCLUDING COMMENTS INCLUDING STORAGE) PARTITION BY RANGE (%I)', p_table, old, p_column);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I PRIMARY KEY (id, %I)', p_table, p_table || '_pkey', p_column);
    IF tbl_comment IS NOT NULL THEN
        EXECUTE format('COMMENT ON TABLE %I IS %L', p_table, tbl_comment);
    END IF;

    IF is_tz THEN
        EXECUTE format('SELECT date_trunc(''month'', min(%I) AT TIME ZONE ''UTC'')::date FROM %I', p_column, old)
            INTO month;
    ELSE
        EXECUTE format('SELECT date_trunc(''month'', min(%I))::date FROM %I', p_column, old)
            INTO month;
    END IF;
    month := least(
        coalesce(month, date_trunc('month', now() AT TIME ZONE 'UTC')::date),
        date_trunc('month', now() AT TIME ZONE 'UTC')::date
    );
    last_month := (date_trunc('month', now() AT TIME ZONE 'UTC')::date + interval '12 months')::date;
    WHILE month <= last_month LOOP
        IF is_tz THEN
            from_lit := to_char(month, 'YYYY-MM-DD') || ' 00:00:00+00';
            to_lit   := to_char((month + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00';
        ELSE
            from_lit := to_char(month, 'YYYY-MM-DD');
            to_lit   := to_char((month + interval '1 month')::date, 'YYYY-MM-DD');
        END IF;
        EXECUTE format('CREATE TABLE %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
                       p_table || '_p' || to_char(month, 'YYYYMM'), p_table, from_lit, to_lit);
        month := (month + interval '1 month')::date;
    END LOOP;
    EXECUTE format('CREATE TABLE %I PARTITION OF %I DEFAULT', p_table || '_default', p_table);

    FOREACH stmt IN ARRAY coalesce(index_defs, '{}') LOOP EXECUTE stmt; END LOOP;

    EXECUTE format('INSERT INTO %I SELECT * FROM %I', p_table, old);
    EXECUTE format('SELECT count(*) FROM %I', old) INTO n_old;
    EXECUTE format('SELECT count(*) FROM %I', p_table) INTO n_new;
    IF n_old <> n_new THEN
        RAISE EXCEPTION 'partition_table_monthly: % copied % of % rows', p_table, n_new, n_old;
    END IF;

    FOREACH stmt IN ARRAY coalesce(trigger_defs, '{}') LOOP EXECUTE stmt; END LOOP;
    FOREACH stmt IN ARRAY coalesce(grants, '{}') LOOP EXECUTE stmt; END LOOP;
    IF rls THEN
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', p_table);
    END IF;
    IF force_rls THEN
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', p_table);
    END IF;
    FOREACH stmt IN ARRAY coalesce(policy_defs, '{}') LOOP EXECUTE stmt; END LOOP;
    PERFORM apply_partition_rls();

    EXECUTE format('DROP TABLE %I', old);
    RETURN format('%s: %s rows into monthly partitions on %s', p_table, n_new, p_column);
END;
$_$;

SELECT ensure_partitions_with_rls();
