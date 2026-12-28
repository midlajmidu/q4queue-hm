"""Rename Hospital branch user roles: head_staff -> hospital_staff, staff -> doctor."""

from alembic import op

revision = "z035_rename_hospital_roles"
down_revision = "z034_add_hospital_branch_support"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE users u
        SET role = CASE u.role
            WHEN 'head_staff' THEN 'hospital_staff'
            WHEN 'staff' THEN 'doctor'
            ELSE u.role
        END
        FROM organizations o
        WHERE u.org_id = o.id
          AND o.branch_type = 'hospital'
          AND u.role IN ('head_staff', 'staff')
        """
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE users u
        SET role = CASE u.role
            WHEN 'hospital_staff' THEN 'head_staff'
            WHEN 'doctor' THEN 'staff'
            ELSE u.role
        END
        FROM organizations o
        WHERE u.org_id = o.id
          AND o.branch_type = 'hospital'
          AND u.role IN ('hospital_staff', 'doctor')
        """
    )
