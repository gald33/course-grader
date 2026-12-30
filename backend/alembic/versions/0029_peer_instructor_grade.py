"""Peer rounds: the instructor's own grade per team (presentations.instructor_grade,
0-10) and its share of each student's round final (review_rounds.instructor_weight).

Additive only: a nullable column and one with a server default. No grade is set
by this, so every round scores exactly as before until the instructor enters one.

Revision ID: 0029_peer_instructor_grade
Revises: 0028_peer_round_llm_weight
Create Date: 2026-12-30
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0029_peer_instructor_grade"
down_revision: Union[str, None] = "0028_peer_round_llm_weight"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("presentations") as batch:
        batch.add_column(sa.Column("instructor_grade", sa.Float(), nullable=True))
    with op.batch_alter_table("review_rounds") as batch:
        batch.add_column(sa.Column("instructor_weight", sa.Float(), nullable=False, server_default=sa.text(repr(1 / 3))))


def downgrade() -> None:
    with op.batch_alter_table("review_rounds") as batch:
        batch.drop_column("instructor_weight")
    with op.batch_alter_table("presentations") as batch:
        batch.drop_column("instructor_grade")
