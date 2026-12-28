"""initial schema

Revision ID: 001_initial
Revises:
"""
from alembic import op

revision = "001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    from app.core.database import Base
    from app.models import entities
    Base.metadata.create_all(bind=bind)


def downgrade():
    bind = op.get_bind()
    from app.core.database import Base
    from app.models import entities
    Base.metadata.drop_all(bind=bind)
