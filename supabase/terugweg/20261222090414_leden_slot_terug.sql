-- Terugweg. LET OP: dit zet het lek weer open.
GRANT ALL ON TABLE public.organization_members, public.invitations TO anon, authenticated;
CREATE POLICY members_insert ON public.organization_members FOR INSERT WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY members_update ON public.organization_members FOR UPDATE USING (user_id = (SELECT auth.uid()));
CREATE POLICY members_delete ON public.organization_members FOR DELETE USING (user_id = (SELECT auth.uid()));
CREATE POLICY invitations_org ON public.invitations USING (organization_id IN (SELECT organization_members.organization_id FROM public.organization_members WHERE organization_members.user_id = (SELECT auth.uid())));
