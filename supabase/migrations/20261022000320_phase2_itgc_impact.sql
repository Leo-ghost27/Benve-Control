-- Phase 2 / Module 4 completion: ITGC dependency impact assessments.
--
-- When an ITGC exception (or an automated-control exception) is raised, the controls that may depend on
-- it are FLAGGED and a documented impact-assessment task is created for each. Nothing is concluded
-- automatically: a preparer records a proposed reliance conclusion with reasoning, and a reviewer with
-- explicit review authority approves that exact version. Approved assessments are never edited; reopening
-- needs permission and a rationale. Writes happen only through the functions below.
begin;

create table if not exists public.itgc_impact_assessments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  itgc_exception_id uuid not null references public.itgc_exceptions(id) on delete restrict,
  affected_kind text not null,
  automated_control_id uuid references public.automated_controls(id) on delete restrict,
  control_id uuid references public.controls(id) on delete restrict,
  label text not null,
  status text not null default 'pending',
  proposed_conclusion text,
  assessment_text text,
  content_hash text,
  assigned_to uuid references auth.users(id) on delete set null,
  due_date date,
  assessed_by uuid references auth.users(id) on delete set null,
  assessed_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  last_reopen_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint itgc_impact_kind check (
    (affected_kind = 'automated_control' and automated_control_id is not null) or
    (affected_kind = 'control' and control_id is not null and automated_control_id is null)),
  constraint itgc_impact_status check (status in ('pending','assessed','approved','returned')),
  constraint itgc_impact_conclusion check (proposed_conclusion is null or proposed_conclusion in
    ('no_impact','rely_with_additional_procedures','cannot_rely','unable_to_conclude'))
);
create unique index if not exists uq_itgc_impact_ac on public.itgc_impact_assessments (itgc_exception_id, automated_control_id) where automated_control_id is not null;
create unique index if not exists uq_itgc_impact_ctl on public.itgc_impact_assessments (itgc_exception_id, control_id) where automated_control_id is null;
create index if not exists idx_itgc_impact_org on public.itgc_impact_assessments (organization_id, status, due_date);
alter table public.itgc_impact_assessments enable row level security;

drop policy if exists "p2 itgc impact select" on public.itgc_impact_assessments;
create policy "p2 itgc impact select" on public.itgc_impact_assessments for select using (
  public.p2_is_internal(organization_id)
  or (public.p2_has_role(organization_id, array['external_auditor','viewer']) and status = 'approved'));

create or replace function public.p2_itgc_impact_same_org()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.itgc_exceptions where id = new.itgc_exception_id and organization_id = new.organization_id) then
    raise exception 'Cross-tenant reference: exception belongs to another client' using errcode = 'P0001'; end if;
  if new.automated_control_id is not null and not exists (select 1 from public.automated_controls where id = new.automated_control_id and organization_id = new.organization_id) then
    raise exception 'Cross-tenant reference: automated control belongs to another client' using errcode = 'P0001'; end if;
  if new.control_id is not null and not exists (select 1 from public.controls where id = new.control_id and organization_id = new.organization_id) then
    raise exception 'Cross-tenant reference: control belongs to another client' using errcode = 'P0001'; end if;
  return new;
end; $$;

create or replace function public.p2_itgc_impact_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated','anon') then raise exception 'Impact assessments are created when an exception is raised' using errcode = 'P0001'; end if;
    return new;
  elsif tg_op = 'DELETE' then
    if current_user in ('authenticated','anon') then raise exception 'Impact assessments cannot be deleted' using errcode = 'P0001'; end if;
    return old;
  end if;
  if current_user in ('authenticated','anon') then raise exception 'Impact assessments change only through the workflow functions' using errcode = 'P0001'; end if;
  if (new.organization_id, new.itgc_exception_id, new.affected_kind, new.automated_control_id, new.control_id, new.label)
     is distinct from (old.organization_id, old.itgc_exception_id, old.affected_kind, old.automated_control_id, old.control_id, old.label) then
    raise exception 'The exception and the affected control of an assessment cannot be changed' using errcode = 'P0001';
  end if;
  if old.status = 'approved' and new.status = 'approved'
     and (new.proposed_conclusion, new.assessment_text, new.content_hash, new.decided_by, new.decided_at, new.decision_note)
         is distinct from (old.proposed_conclusion, old.assessment_text, old.content_hash, old.decided_by, old.decided_at, old.decision_note) then
    raise exception 'An approved assessment cannot be overwritten: reopen it with a rationale' using errcode = 'P0001';
  end if;
  if old.status is distinct from new.status and not (
       (old.status in ('pending','returned') and new.status = 'assessed') or
       (old.status = 'assessed' and new.status in ('approved','returned')) or
       (old.status = 'approved' and new.status = 'pending')) then
    raise exception 'Illegal impact assessment transition % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end; $$;

drop trigger if exists itgc_impact_same_org on public.itgc_impact_assessments;
create trigger itgc_impact_same_org before insert or update on public.itgc_impact_assessments for each row execute function public.p2_itgc_impact_same_org();
drop trigger if exists itgc_impact_guard on public.itgc_impact_assessments;
create trigger itgc_impact_guard before insert or update or delete on public.itgc_impact_assessments for each row execute function public.p2_itgc_impact_guard();
drop trigger if exists itgc_impact_audit on public.itgc_impact_assessments;
create trigger itgc_impact_audit after insert or update or delete on public.itgc_impact_assessments for each row execute function public.p2_audit();

-- Seeding: flag potentially affected controls when an exception is raised. No conclusion is drawn.
create or replace function public.p2_itgc_impact_seed(p_exception uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare x public.itgc_exceptions%rowtype; v_sys uuid; n integer := 0; v_added integer;
begin
  select * into x from public.itgc_exceptions where id = p_exception;
  if not found then return 0; end if;
  if x.itgc_control_id is not null then
    select system_id into v_sys from public.itgc_controls where id = x.itgc_control_id;
    insert into public.itgc_impact_assessments (organization_id, itgc_exception_id, affected_kind, automated_control_id, label, assigned_to, due_date)
      select x.organization_id, x.id, 'automated_control', a.id, 'Automated control ' || a.control_ref, x.assigned_to, current_date + 14
        from public.automated_controls a where a.organization_id = x.organization_id and a.depends_on_itgc_id = x.itgc_control_id
      on conflict do nothing;
    get diagnostics v_added = row_count; n := n + v_added;
    if v_sys is not null then
      insert into public.itgc_impact_assessments (organization_id, itgc_exception_id, affected_kind, control_id, label, assigned_to, due_date)
        select x.organization_id, x.id, 'control', d.control_id, 'Control ' || c.code || ' (relies on the affected system)', x.assigned_to, current_date + 14
          from public.control_system_dependencies d join public.controls c on c.id = d.control_id
         where d.organization_id = x.organization_id and d.system_id = v_sys
        on conflict do nothing;
      get diagnostics v_added = row_count; n := n + v_added;
    end if;
  end if;
  if x.automated_control_id is not null then
    insert into public.itgc_impact_assessments (organization_id, itgc_exception_id, affected_kind, control_id, label, assigned_to, due_date)
      select x.organization_id, x.id, 'control', a.linked_sox_control_id, 'Control ' || c.code || ' (linked to the failed automated control)', x.assigned_to, current_date + 14
        from public.automated_controls a join public.controls c on c.id = a.linked_sox_control_id
       where a.id = x.automated_control_id and a.linked_sox_control_id is not null
      on conflict do nothing;
    get diagnostics v_added = row_count; n := n + v_added;
  end if;
  return n;
end; $$;

create or replace function public.p2_itgc_impact_on_exception()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.p2_itgc_impact_seed(new.id);
  return new;
end; $$;
drop trigger if exists itgc_exceptions_impact_seed on public.itgc_exceptions;
create trigger itgc_exceptions_impact_seed after insert on public.itgc_exceptions for each row execute function public.p2_itgc_impact_on_exception();

-- Re-run seeding for an exception (idempotent; never duplicates or alters existing assessments).
create or replace function public.p2_itgc_impact_generate(p_exception uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.itgc_exceptions where id = p_exception;
  if v_org is null or not public.p2_has_role(v_org, array['owner','admin','controller','internal_auditor']) then
    raise exception 'Not permitted' using errcode = '42501'; end if;
  return public.p2_itgc_impact_seed(p_exception);
end; $$;

create or replace function public.p2_itgc_impact_hash_of(p_id uuid, p_conclusion text, p_text text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(p_id::text || E'\x1f' || coalesce(p_conclusion, '') || E'\x1f' || coalesce(p_text, ''), 'UTF8')), 'hex');
$$;

create or replace function public.p2_itgc_impact_assign(p_id uuid, p_user uuid, p_due date)
returns void language plpgsql security definer set search_path = public as $$
declare i public.itgc_impact_assessments%rowtype;
begin
  select * into i from public.itgc_impact_assessments where id = p_id for update;
  if not found or not public.p2_has_role(i.organization_id, array['owner','admin','controller','internal_auditor']) then
    raise exception 'Not permitted' using errcode = '42501'; end if;
  if i.status = 'approved' then raise exception 'An approved assessment cannot be reassigned: reopen it first'; end if;
  if p_user is not null and not exists (select 1 from public.organization_members m where m.organization_id = i.organization_id and m.user_id = p_user
        and m.role::text in ('owner','admin','controller','internal_auditor','adviser','cfo')) then
    raise exception 'The assignee must be an internal member of this client' using errcode = 'P0001'; end if;
  update public.itgc_impact_assessments set assigned_to = p_user, due_date = coalesce(p_due, due_date) where id = p_id;
end; $$;

create or replace function public.p2_itgc_impact_assess(p_id uuid, p_conclusion text, p_text text)
returns text language plpgsql security definer set search_path = public as $$
declare i public.itgc_impact_assessments%rowtype; v_hash text;
begin
  select * into i from public.itgc_impact_assessments where id = p_id for update;
  if not found or not public.p2_has_role(i.organization_id, array['owner','admin','controller','internal_auditor']) then
    raise exception 'Not permitted' using errcode = '42501'; end if;
  if i.status not in ('pending','assessed','returned') then raise exception 'This assessment is already approved: reopen it with a rationale to change it'; end if;
  if p_conclusion not in ('no_impact','rely_with_additional_procedures','cannot_rely','unable_to_conclude') then
    raise exception 'Choose a reliance conclusion'; end if;
  if length(coalesce(btrim(p_text), '')) < 20 then raise exception 'Document the reasoning (at least 20 characters)'; end if;
  v_hash := public.p2_itgc_impact_hash_of(p_id, p_conclusion, btrim(p_text));
  update public.itgc_impact_assessments set status = 'assessed', proposed_conclusion = p_conclusion, assessment_text = btrim(p_text),
         content_hash = v_hash, assessed_by = auth.uid(), assessed_at = now(), decided_by = null, decided_at = null, decision_note = null where id = p_id;
  return v_hash;
end; $$;

create or replace function public.p2_itgc_impact_decide(p_id uuid, p_decision text, p_note text, p_expected_hash text)
returns void language plpgsql security definer set search_path = public as $$
declare i public.itgc_impact_assessments%rowtype; v_sep boolean;
begin
  select * into i from public.itgc_impact_assessments where id = p_id for update;
  if not found then raise exception 'Assessment not found'; end if;
  if not public.p2_can_review(i.organization_id) then
    raise exception 'Only a reviewer who has been explicitly assigned review-approval authority can decide an impact assessment' using errcode = '42501'; end if;
  if p_decision not in ('approved','returned') then raise exception 'Decision must be approved or returned'; end if;
  if i.status <> 'assessed' then raise exception 'This assessment is not awaiting a decision (%)', i.status; end if;
  v_sep := coalesce((select require_separate_review from public.engagement_review_settings where organization_id = i.organization_id), true);
  if v_sep and auth.uid() = i.assessed_by then
    raise exception 'This engagement requires a separate reviewer: the preparer cannot decide their own assessment' using errcode = 'P0001'; end if;
  if p_expected_hash is distinct from i.content_hash
     or i.content_hash is distinct from public.p2_itgc_impact_hash_of(i.id, i.proposed_conclusion, i.assessment_text) then
    raise exception 'The assessment is not the version you reviewed: reload and review again' using errcode = 'P0001'; end if;
  if length(coalesce(btrim(p_note), '')) < 10 then raise exception 'A decision rationale of at least 10 characters is required'; end if;
  update public.itgc_impact_assessments set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = btrim(p_note) where id = p_id;
end; $$;

create or replace function public.p2_itgc_impact_reopen(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare i public.itgc_impact_assessments%rowtype;
begin
  select * into i from public.itgc_impact_assessments where id = p_id for update;
  if not found or not (public.p2_can_review(i.organization_id) or public.p2_has_role(i.organization_id, array['owner','admin'])) then
    raise exception 'Not permitted to reopen an approved assessment' using errcode = '42501'; end if;
  if i.status <> 'approved' then raise exception 'Only an approved assessment can be reopened'; end if;
  if length(coalesce(btrim(p_reason), '')) < 10 then raise exception 'A reopening rationale of at least 10 characters is required'; end if;
  update public.itgc_impact_assessments set status = 'pending', content_hash = null, decided_by = null, decided_at = null,
         decision_note = null, last_reopen_reason = btrim(p_reason) where id = p_id;
  perform public.p2_log(i.organization_id, 'reopened', 'itgc_impact_assessments', p_id, jsonb_build_object('reason_recorded', true));
end; $$;


-- Reports: include impact assessments (replaces the Module 5 functions; grants are preserved).
create or replace function public.p2_rpt_itgc(p_org uuid, p_period uuid, p_entity uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_rows jsonb; v_defs jsonb; cov jsonb;
begin
  perform public.p2_rpt_guard(p_org, p_period, p_entity);
  cov := public.p2_itgc_coverage(p_org);
  with sys as (
    select s->>'id' as sid, s->>'name' as sname, (s->>'in_scope')::boolean as in_scope, s->>'relevance' as relevance, s->'gaps' as gaps
      from jsonb_array_elements(coalesce(cov->'systems', '[]'::jsonb)) s),
  gaps as (
    select sys.sid, sys.sname, g->>'code' as code, g->>'ref' as gref
      from sys cross join lateral jsonb_array_elements(sys.gaps) g),
  r as (
    select 'systems_total' k, 'itgc_system' rtype, sid::uuid rid, sname ref, null::text status, null::date due, relevance detail, null::date since from sys
    union all select 'systems_in_scope', 'itgc_system', sid::uuid, sname, null, null::date, relevance, null::date from sys where in_scope
    union all select 'systems_with_gaps', 'itgc_system', sid::uuid, sname, null, null::date, relevance, null::date from sys where jsonb_array_length(gaps) > 0
    union all select 'gaps_total', 'itgc_system', sid::uuid, sname || ': ' || code || coalesce(' ' || gref, ''), null, null::date, code, null::date from gaps
    union all select 'gap_' || code, 'itgc_system', sid::uuid, sname || ': ' || code || coalesce(' ' || gref, ''), null, null::date, code, null::date from gaps
    union all select 'dependencies', 'dependency', d.id, c.code || ' relies on ' || s.name, null, null::date, d.dependency_type, d.created_at::date
      from public.control_system_dependencies d
      join public.controls c on c.id = d.control_id and c.organization_id = p_org
      join public.itgc_systems s on s.id = d.system_id and s.organization_id = p_org
     where d.organization_id = p_org
    union all select 'exceptions_open', 'itgc_exception', x.id, left(coalesce(x.description, 'ITGC exception'), 70), x.status, null::date, null, x.raised_at::date
      from public.itgc_exceptions x where x.organization_id = p_org and x.status in ('open','in_review')
    union all select 'exceptions_deficiency', 'itgc_exception', x.id, left(coalesce(x.description, 'ITGC exception'), 70), x.status, null::date, null, x.raised_at::date
      from public.itgc_exceptions x where x.organization_id = p_org and x.status = 'deficiency_raised'
    union all select 'automated_no_config', 'automated_control', a.id, a.control_ref, a.status, null::date, null, a.created_at::date
      from public.automated_controls a where a.organization_id = p_org and a.status = 'active'
       and not exists (select 1 from public.automated_control_configurations c where c.automated_control_id = a.id and c.status = 'approved')
    union all select 'impact_total', 'itgc_impact', i.id, i.label, i.status, i.due_date, i.proposed_conclusion, i.created_at::date
      from public.itgc_impact_assessments i where i.organization_id = p_org
    union all select 'impact_' || i.status, 'itgc_impact', i.id, i.label, i.status, i.due_date, i.proposed_conclusion, i.created_at::date
      from public.itgc_impact_assessments i where i.organization_id = p_org
    union all select 'impact_overdue', 'itgc_impact', i.id, i.label, i.status, i.due_date, i.proposed_conclusion, i.created_at::date
      from public.itgc_impact_assessments i where i.organization_id = p_org and i.status <> 'approved' and i.due_date < current_date
    union all select 'reliance_' || i.proposed_conclusion, 'itgc_impact', i.id, i.label, i.status, i.due_date, i.proposed_conclusion, i.created_at::date
      from public.itgc_impact_assessments i where i.organization_id = p_org and i.status = 'approved'
  )
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_rows from r;

  select jsonb_agg(jsonb_build_object('k', k, 'l', l, 'b', b) order by o) into v_defs from (values
    (1,'systems_total','Systems in inventory','Active (not inactive) systems in the ITGC inventory.'),
    (2,'systems_in_scope','Systems in scope for financial reporting','Systems flagged in scope.'),
    (3,'systems_with_gaps','Systems with at least one coverage gap','Systems that have one or more coverage gaps listed below.'),
    (4,'gaps_total','Coverage gaps (all types)','Each gap counted once per system and control; a system with several gaps contributes several.'),
    (5,'gap_no_itgc','Gap: high/medium-relevance in-scope system with no ITGC mapped','Rule-based gap, not a conclusion on control effectiveness.'),
    (6,'gap_missing_access','Gap: no access ITGC','Rule-based gap.'),
    (7,'gap_missing_change','Gap: no change-management ITGC','Rule-based gap.'),
    (8,'gap_missing_operations','Gap: no operations ITGC','Rule-based gap.'),
    (9,'gap_untested_itgc','Gap: ITGC not yet tested','ITGC with no test plan or a plan not started.'),
    (10,'gap_unmapped_itgc','Gap: ITGC not mapped to a financial control','ITGC with no linked control.'),
    (11,'gap_itgc_open_exception','Gap: ITGC with open exception','Open or in-review ITGC exception.'),
    (12,'gap_config_not_approved','Gap: automated control configuration not approved','No approved configuration version.'),
    (13,'gap_automated_untested','Gap: automated control not tested','No test plan linked.'),
    (14,'gap_change_dependency_unmapped','Gap: change dependency described but not mapped','Dependency described in text with no ITGC link.'),
    (15,'gap_automated_open_exception','Gap: automated control with open exception','Open or in-review exception.'),
    (16,'dependencies','Control-to-system dependencies','Rows in the dependency map (one per control, system and dependency type).'),
    (17,'exceptions_open','ITGC exceptions open / in review','Failed ITGC and automated-control test steps awaiting a reviewer decision.'),
    (18,'exceptions_deficiency','ITGC exceptions referred as deficiencies','Exceptions a reviewer routed into deficiency evaluation (no classification implied).'),
    (19,'automated_no_config','Automated controls with no approved configuration','Active automated controls without an approved configuration version.'),
    (20,'impact_total','Dependency impact assessments','One per dependent automated control or financial control, created when an ITGC exception is raised. Counts every assessment regardless of status.'),
    (21,'impact_pending','  impact assessments: not yet assessed','Status = pending: flagged as potentially affected but no assessment recorded.'),
    (22,'impact_assessed','  impact assessments: awaiting review','Status = assessed: a preparer recorded a conclusion that a reviewer has not yet decided.'),
    (23,'impact_approved','  impact assessments: reviewer-approved','Status = approved: a reviewer approved this exact assessment.'),
    (24,'impact_returned','  impact assessments: returned for rework','Status = returned.'),
    (25,'impact_overdue','Impact assessments overdue','Not approved and due date before today.'),
    (26,'reliance_no_impact','Approved reliance conclusion: no impact','Approved assessments whose conclusion is that reliance is not affected.'),
    (27,'reliance_rely_with_additional_procedures','Approved reliance conclusion: rely with additional procedures','Approved assessments concluding reliance is possible with documented additional procedures.'),
    (28,'reliance_cannot_rely','Approved reliance conclusion: cannot rely','Approved assessments concluding the control cannot be relied on. This is a reliance conclusion, not a deficiency classification.'),
    (29,'reliance_unable_to_conclude','Approved reliance conclusion: unable to conclude','Approved assessments recording that a conclusion could not be reached.')
  ) d(o, k, l, b);

  return jsonb_build_object('section', 'itgc', 'title', 'ITGC dependencies and open issues',
    'metrics', public.p2_rpt_build(v_defs, v_rows),
    'notes', jsonb_build_array(
      'The ITGC inventory is a point-in-time position as at generation; it is not filtered by reporting period or entity.',
      'An ITGC issue does not by itself conclude that dependent automated controls failed. A reviewer-supported reliance decision is required.',
      'Impact assessments are created for dependent controls when an ITGC exception is raised. A reliance conclusion counts only once a reviewer has approved it; this report does not conclude that dependent controls failed.'));
end; $$;

create or replace function public.p2_rpt_backlog(p_org uuid, p_period uuid, p_entity uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_rows jsonb; v_defs jsonb;
begin
  perform public.p2_rpt_guard(p_org, p_period, p_entity);
  with b as (
    select 'workpaper' as kind, wr.record_type as rtype, wr.record_id as rid,
           coalesce(tp.name, df.title, 'record') as ref, 'submitted' as status, wr.submitted_at::date as since
      from public.workpaper_reviews wr
      left join public.test_plans tp on wr.record_type = 'test_plan' and tp.id = wr.record_id
      left join public.deficiencies df on wr.record_type = 'deficiency' and df.id = wr.record_id
     where wr.organization_id = p_org and wr.status = 'submitted'
    union all select 'ccm_summary', 'ccm_summary', s.id, 'CCM summary', s.status, s.submitted_at::date
      from public.ccm_summaries s where s.organization_id = p_org and s.reporting_period_id = p_period and s.status = 'submitted'
    union all select 'group_summary', 'group_summary', s.id, s.title, s.status, s.submitted_at::date
      from public.group_icfr_summaries s where s.organization_id = p_org and s.reporting_period_id = p_period and s.status = 'submitted'
    union all select 'readiness_assessment', 'readiness_assessment', a.id, coalesce(nullif(a.target_milestone,''), 'Assessment'), a.status, a.submitted_at::date
      from public.readiness_assessments a where a.organization_id = p_org and a.reporting_period_id = p_period and a.status = 'submitted'
    union all select 'readiness_gap', 'readiness_gap', g.id, left(coalesce(nullif(g.description,''), g.requirement, 'gap'), 70), g.status, g.submitted_at::date
      from public.readiness_gaps g join public.readiness_assessments a on a.id = g.readiness_assessment_id
     where g.organization_id = p_org and a.reporting_period_id = p_period and g.status = 'submitted'
    union all select 'questionnaire', 'questionnaire', q.id, en.name || ' (' || coalesce(q.period, 'no period label') || ')', q.status, q.submitted_at::date
      from public.subsidiary_questionnaires q join public.entities en on en.id = q.entity_id
     where q.organization_id = p_org and q.reporting_period_id = p_period and q.status = 'submitted'
       and q.group_review_status in ('not_started','in_review','clarification_requested')
    union all select 'itgc_config', 'automated_control', c.automated_control_id, 'Configuration v' || c.version, c.status, c.submitted_at::date
      from public.automated_control_configurations c where c.organization_id = p_org and c.status = 'submitted'
    union all select 'itgc_exception', 'itgc_exception', x.id, left(coalesce(x.description, 'ITGC exception'), 70), x.status, x.raised_at::date
      from public.itgc_exceptions x where x.organization_id = p_org and x.status in ('open','in_review')
    union all select 'itgc_impact', 'itgc_impact', i.id, i.label, i.status, i.assessed_at::date
      from public.itgc_impact_assessments i where i.organization_id = p_org and i.status = 'assessed'
    union all select 'scope', 'engagement_scope', s.id, s.title, s.status, s.submitted_at::date
      from public.engagement_scopes s where s.organization_id = p_org and s.reporting_period_id = p_period and s.status = 'submitted'
    union all select 'report_pack', 'report_pack', rp.id, rp.title, rp.status, rp.submitted_at::date
      from public.report_packs rp where rp.organization_id = p_org and rp.reporting_period_id = p_period and rp.status = 'submitted'
  ),
  r as (
    select 'backlog_total' k, rtype, rid, ref, status, null::date due, kind detail, since from b
    union all select 'backlog_' || kind, rtype, rid, ref, status, null::date, kind, since from b
    union all select 'backlog_age_' || public.p2_rpt_age(current_date - since), rtype, rid, ref, status, null::date, kind, since from b
  )
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_rows from r;

  select jsonb_agg(jsonb_build_object('k', k, 'l', l, 'b', b) order by o) into v_defs from (values
    (1,'backlog_total','Items awaiting review (all types)','Sum of the type rows below: each item is counted once under its type.'),
    (2,'backlog_workpaper','Test plans and deficiencies awaiting review','Submitted workpaper reviews (client-wide, not period-filtered).'),
    (3,'backlog_ccm_summary','CCM summaries awaiting review','Submitted, this period.'),
    (4,'backlog_group_summary','Group ICFR summaries awaiting review','Submitted, this period.'),
    (5,'backlog_readiness_assessment','Readiness assessments awaiting review','Submitted, this period.'),
    (6,'backlog_readiness_gap','Readiness gaps awaiting review','Submitted, on this period''s assessments.'),
    (7,'backlog_questionnaire','Questionnaires awaiting group review','Submitted and group review not yet concluded, this period.'),
    (8,'backlog_itgc_config','Automated-control configurations awaiting review','Submitted (client-wide).'),
    (9,'backlog_itgc_exception','ITGC exceptions awaiting a reviewer decision','Open or in review (client-wide).'),
    (17,'backlog_itgc_impact','ITGC impact assessments awaiting review','Assessed and not yet decided (client-wide).'),
    (10,'backlog_scope','Scoping documents awaiting sign-off','Submitted, this period.'),
    (11,'backlog_report_pack','Report packs awaiting review','Submitted, this period.'),
    (12,'backlog_age_0_30','Waiting 0-30 days','Age of the wait = today minus the submission/raised date. The age rows are a breakdown of the total.'),
    (13,'backlog_age_31_60','Waiting 31-60 days','As above.'),
    (14,'backlog_age_61_90','Waiting 61-90 days','As above.'),
    (15,'backlog_age_91_plus','Waiting over 90 days','As above.'),
    (16,'backlog_age_unknown','Waiting: submission date not recorded','As above.')
  ) d(o, k, l, b);

  return jsonb_build_object('section', 'review_backlog', 'title', 'Review backlog',
    'metrics', public.p2_rpt_build(v_defs, v_rows),
    'notes', jsonb_build_array('Some sources are period-specific and some are client-wide; each row states which.'));
end; $$;

do $$
declare f text;
begin
  foreach f in array array['p2_itgc_impact_same_org()', 'p2_itgc_impact_guard()', 'p2_itgc_impact_on_exception()', 'p2_itgc_impact_seed(uuid)',
                           'p2_itgc_impact_hash_of(uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['p2_itgc_impact_generate(uuid)', 'p2_itgc_impact_assign(uuid, uuid, date)', 'p2_itgc_impact_assess(uuid, text, text)',
                           'p2_itgc_impact_decide(uuid, text, text, text)', 'p2_itgc_impact_reopen(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
